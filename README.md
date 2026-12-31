# CFBAMX — Calendarios de Fútbol Americano México

App full-stack para publicar calendarios, resultados y transmisiones de ligas de fútbol americano en México. Cada usuario puede administrar varias organizaciones desde una sola cuenta (ligas, equipos, y más adelante empresas/medios); los equipos pueden entregarse como perfil independiente a su propio representante.

## Stack real

|Parte|Tecnología|
|-|-|
|Backend|Node.js + Express|
|Base de datos|PostgreSQL, hosteado en [Neon](https://neon.tech) (plan gratuito)|
|Frontend|React + Vite|
|Imágenes (logos, fotos)|Cloudinary (plan gratuito)|
|Deploy backend|Render (plan gratuito)|
|Deploy frontend|Vercel (plan gratuito)|
|Notificaciones push|Web Push (VAPID), sin servicio de terceros. **En pausa** desde el 2026-09-24 — ver "Notificaciones"|

> Nota: versiones antiguas de este README mencionaban SQLite — eso ya no aplica, el proyecto usa Postgres desde hace tiempo.

## Qué cambió y cuándo

El histórico del proyecto —lo que se construyó, lo que se cerró y el
post-mortem de los bugs que salieron en el camino— vive en
[`docs/CHANGELOG.md`](docs/CHANGELOG.md).

Las reglas de trabajo (nunca probar contra producción, los libros de dinero son
append-only, se resuelve al leer y no se migra) están en
[`CLAUDE.md`](CLAUDE.md).

## Qué tan avanzado está cada parte

Vive en [`docs/ESTADO.md`](docs/ESTADO.md): cada producto con su **nivel**
(definido · construido · verificado · en producción · en uso), la evidencia que
lo prueba y los pendientes que lo detienen. Hasta el 2026-09-22 esta sección era
una tabla de porcentajes puestos a ojo; se cambió porque medía cuánto se
construyó y no si sirve.

## Pendientes abiertos

Viven en [`docs/PENDIENTES.md`](docs/PENDIENTES.md), con un ID fijo (`PD-01`,
`PD-02`…) y una prioridad (P0 · P1 · P2). Es el **único** lugar de lo que falta:
cuando una sección de este README dice "ver Pendientes abiertos", el detalle
está ahí. El commit que cierra un pendiente borra su renglón y deja la entrada
en `docs/CHANGELOG.md`.

## Cadencia del cron

Un solo endpoint —`POST /api/notifications/trigger`, con `x-cron-secret`— y
**dos cadencias**. Se puede llamar con la frecuencia que sea: el endpoint se
encarga de que cada mitad corra a su ritmo.

| Bloque | Cuándo corre | Qué hace |
|---|---|---|
| Partidos | **cada** llamada | Push de "próximo" / "en vivo" (en pausa, ver "Notificaciones"), y los avisos a la bandeja de la liga de marcador faltante y partido no iniciado |
| Cobranza | **una vez al día** | `runBillingReminders` (liga→equipo), `runPlayerBillingReminders` (equipo→jugadores) y `runMonthlyChargeGeneration`, juntas en `utils/cobranzaDiaria.js` |

**Por qué no podían compartir cadencia.** Los avisos de partido leen una ventana
de una hora (`match_date BETWEEN NOW() - 3h AND NOW() + 1h`): con un cron diario,
casi ningún partido cae dentro y el aviso no se manda nunca. La cobranza es lo
contrario — con una corrida al día sobra, y más que eso es barrer los dos libros
completos decenas de veces sin nada nuevo que encontrar. Antes de separarlas una
de las dos mitades estaba mal servida y, como la frecuencia del cron no se
conocía, no había forma de saber cuál.

**El candado diario es de la base, no del código** (`utils/cronSchedule.js`),
mismo criterio que `idx_club_ledger_auto_cycle`: la corrida reclama el día
insertando su fila en `cron_runs`, que tiene `UNIQUE (phase, ran_on)` y
`ON CONFLICT DO NOTHING`. Quien no gane la reclamación se salta esas fases. Seis
llamadas simultáneas dejan exactamente una corriendo; con un `SELECT` y un `if`
en JS habría ventana de carrera de verdad, y del otro lado de esa ventana está
la generación de dinero.

Tres detalles de esa mecánica:

- `ran_on` usa `HOY_MX`, no `CURRENT_DATE`. Con Neon en UTC el día se cortaría a
  las 18:00 hora de México — el mismo desfase que documenta `utils/sqlDates.js`.
- Una corrida que reclamó y **murió sin terminar** (`finished_at IS NULL` y
  `started_at` de hace más de 15 min) la retoma la siguiente llamada. Sin eso,
  un reinicio a media corrida dejaría el día bloqueado hasta la medianoche.
- Si la tarea diaria lanza, la reclamación **se suelta**, para que el cron
  reintente hoy mismo y no mañana.
- Si vuelve sin lanzar pero **una de sus fases devolvió error**, el día tampoco
  se cierra: el resultado se guarda con sus errores —para que la sección Cron
  del panel lo enseñe— y `finished_at` se queda en `NULL`, la misma marca de una
  corrida que murió a medias, así que la siguiente llamada que llegue pasados
  los 15 minutos la retoma. Reintentar las tres fases solo completa lo que
  faltó, porque son idempotentes. Es `terminada(resultado)` de `runOncePerDay`.
  Hasta el 2026-12-06 un error capturado cerraba el día igual y se perdían los
  recordatorios de ese día (PD-33).

**`?force=1`** vuelve a correr las fases diarias aunque ya hayan corrido hoy. Va
detrás del mismo `CRON_SECRET` y sirve para probar y para recuperar a mano.

**El candado no sustituye a la vía perezosa del panel.** Acota que el cron corra
*de más*; no puede hacer nada si el cron se muere del todo. Por eso
`runMonthlyChargeGeneration` se sigue llamando también desde
`GET /teams/:id/overview` — ver "La mensualidad se genera sola".

### Quién lo dispara

`.github/workflows/cron.yml`, **pedido** cada 15 minutos. Vive en el
repositorio y no en el panel de un proveedor de fuera porque eso era
exactamente el problema: nadie sabía cuál era ni si seguía corriendo. Aquí
queda versionado, se ve en el historial y **falla ruidosamente** — si el
backend no responde, si el HTTP no es 200, o si `partidos_error` o alguno de
los tres errores de la cobranza (`billing_reminders_error`,
`player_billing_reminders_error`, `monthly_charges_error`) no viene `null`, el
paso sale con error y GitHub manda correo. Los tres de la cobranza se revisan
desde el 2026-12-06: antes una mensualidad que no se generaba no le avisaba a
nadie.

**Lo que GitHub entrega de verdad es una llamada cada ~4 horas** (medido el
2026-09-23: 8, 7, 5, 6 y 4 llamadas del 19 al 23 de septiembre). Las llamadas
de la sección Cron coinciden una por una con las corridas del workflow, a la
misma hora, así que **el cron externo de antes ya no llama**: no hay nada que
apagar. A la cobranza le basta, porque corre una vez al día. A los avisos push
de partido no: el de "próximo" salió en 0 de 29 partidos de ONEFA en dos
semanas. Hoy no le importa a nadie, porque 0 dispositivos tienen push activado
y desde el 2026-09-24 el push está en pausa (ver "Notificaciones"); el día que
se encienda, el diseño para arreglarlo está en `PD-02` de `docs/PENDIENTES.md`.
La bandeja no tiene este problema: sus avisos de partido no dependen del cron.

La única excepción es que falten sus dos secretos (`CRON_TARGET_URL` y
`CRON_SECRET`, ya creados el 2026-09-19): ahí avisa y se sale sin error, para
no mandar un correo cada 15 minutos mientras se configura. Los secretos los
limpia de espacios y saltos de línea antes de usarlos — pegarlos arrastra un
`
` con una facilidad pasmosa, y eso tumbó la primera corrida real. `workflow_dispatch` lo dispara a mano desde la pestaña Actions, con
un input `force`.

El secreto se acepta en **dos formatos**, `x-cron-secret: <secreto>` y
`Authorization: Bearer <secreto>`. Es el mismo secreto: varios schedulers
mandan solo el segundo (Vercel Cron entre ellos), y aceptar los dos es lo que
deja cambiar de proveedor sin tocar el backend.

### ¿Sigue vivo? ¿Cada cuánto corre? — sección Cron del panel admin

`GET /api/admin/cron` y la sección **Cron** de `/admin` contestan las dos
preguntas con lo que la propia app registró. Cada llamada al endpoint incrementa
un contador en `cron_runs` (fila `phase='trigger'`, una por día, con `calls` y
`last_call_at`). Una fila por día y no una por llamada: con el cron cada 15
minutos serían ~35 mil filas al año para responder lo mismo.

**La cadencia no se configura, se mide.** 96 llamadas en un día completo son 15
minutos entre una y otra. Por eso el umbral de "atrasado" tampoco es fijo: sale
del ritmo observado, `max(2 × cadencia, 90 min)`, con un techo duro de 36 h para
"sin señal". Así el panel sirve igual con un cron de 15 minutos que con uno
diario — que era justamente el dato que no se tenía.

| Estado | Cuándo |
|---|---|
| 🟢 Corriendo | el silencio cabe en la tolerancia |
| 🟡 Atrasado | pasó de la tolerancia, pero menos de 36 h |
| 🔴 Sin señal | más de 36 h sin llamar, o nunca |

La cadencia se estima con el último día **completo**, nunca con el de hoy: hoy
va a la mitad y daría siempre una frecuencia inventada. La bitácora se poda a
120 días, desde el bloque diario.

### Las dos mitades ya no se tumban entre sí

La fase de partidos vive en su propia función (`faseDePartidos()`) con su
try/catch, y su error sube a la respuesta como `partidos_error`. Antes estaba
todo en línea en el mismo handler, y la **primera** instrucción era
`ensureVapid()`, que lanza si faltan las variables VAPID: una configuración de
push incompleta —o cualquier error en los avisos de partido— devolvía 500 y la
cobranza y la generación de mensualidades no corrían. Dos cosas que no tienen
nada que ver entre sí.

Lo mismo adentro del bloque diario: cada una de sus tres fases captura su error
para no tumbar a las otras —que los recordatorios de la liga fallen no puede
dejar a un club sin su mensualidad— y lo **devuelve** en su `*_error`. Hasta el
2026-12-06 los dos recordatorios se lo tragaban: devolvían el conteo parcial
como si hubieran terminado, contra lo que el mismo handler dice de la fase de
partidos ("capturar no puede significar esconder") (PD-33).

### Qué devuelve

Es el único rastro que deja este handler, así que trae todo lo que pasó:

```json
{
  "ok": true,
  "llamadas_hoy": 37,
  "partidos_error": null,
  "cobranza": {
    "corrio": true,
    "motivo": null,
    "resultado": {
      "billing_reminders":              { "dueSoon": 0, "overdue": 2 },
      "billing_reminders_error":        null,
      "player_billing_reminders":       { "dueSoon": 1, "overdue": 0 },
      "player_billing_reminders_error": null,
      "monthly_charges_created":        23,
      "monthly_charges_error":          null,
      "bitacora_podada":                0
    }
  },
  "monthly_charges_created": 23,
  "monthly_charges_error": null,
  "billing_reminders_error": null,
  "player_billing_reminders_error": null
}
```

`corrio: false` con `motivo: "ya corrió hoy"` es lo normal en toda llamada que no
sea la primera del día. Si una fase falló, `corrio: true` con
`motivo: "no terminó: se reintenta en la siguiente llamada"`. Las claves de la
raíz valen `null` —no `0`— cuando el bloque diario no corrió. Las dos de la
mensualidad están ahí porque eran lo único que esta respuesta decía antes; las
dos de los recordatorios, desde el 2026-12-06, para que `cron.yml` revise los
tres errores en el mismo lugar sin confundir "no corrió hoy" con "falló".

## Notificaciones: la bandeja y el push

Definido el 2026-09-24. Son **dos canales distintos**, y en el código nunca
compartieron nada: ningún aviso salía por los dos.

| | Bandeja | Push |
|---|---|---|
| Qué es | Un aviso guardado que se lee dentro de la app | Un aviso que salta en el celular o la computadora aunque la página esté cerrada |
| Llega a | Una **persona**, en "Mis notificaciones" | Un **dispositivo** que dio permiso en el navegador |
| Cuándo se entera | Al abrir la app: el balón de arriba cuenta lo nuevo | Al instante |
| Depende del cron | No | Sí, para "próximo" y "en vivo" |
| Hoy | Encendida | **En pausa** (ver abajo) |

**La lista de todos los avisos** —qué dice cada uno, cuándo sale, a quién le llega y cuántos
han salido— está en Panel Admin → Notificaciones, y sale de `utils/catalogoDeAvisos.js` (ver
"Notificaciones: todo lo que la app avisa", en "Panel Admin"). Antes de crear un aviso se
busca ahí si ya hay uno que lo diga; uno nuevo se agrega a ese catálogo en el mismo commit, o
su prueba no pasa.

Antes de este cambio cada organización tenía **su propia bandeja**, a la que se
entraba tocando su logo en una cuadrícula, y el aficionado no tenía ninguna: la
opción "En mi bandeja de CFBAMX" del botón de avisos solo guardaba el partido en
"Partidos que sigo". Nada avisaba que había algo nuevo, así que una bandeja que
nadie abría era lo mismo que no tener aviso — el caso de los recordatorios de
cobranza, que llegaban a una página que había que ir a buscar.

### Una sola bandeja por persona: "Mis notificaciones"

La pantalla `/notificaciones` es **una lista**, lo más nuevo arriba, que junta
dos orígenes:

- **Lo de tus organizaciones**: los avisos que ya existían (tabla
  `notifications`, dirigida a una liga o a un equipo), filtrados por lo que tu
  rol puede ver. Cada uno lleva el logo y el nombre de su organización.
- **Lo que sigues**: los avisos de los partidos y equipos que sigues, según las
  cuatro casillas del menú de "Seguir".

Después se sumaron los avisos de tus predicciones (abajo, "Los avisos de tus
predicciones") y, desde el 2026-12-01, lo que CFBAMX le escribe a una sola
persona ("Un mensaje de CFBAMX a una persona").

Se van la cuadrícula de logos de esa pantalla y la sección "Partidos que sigo".
La barra de logos de los paneles (`OrgLogoBar`) se queda: esa sirve para
navegar, no para leer avisos.

**Es una pantalla del aficionado, no un panel de trabajo** (2026-11-08). Vivía
en el panel negro del área con sesión, con renglones de etiquetas chicas: se
leía como bandeja de oficina, y quien más la abre es alguien que sigue un
partido o predice. Va en la noche de la cancha (`--mp-*`, la placa de la página
de un partido): un encabezado con las yardas pintadas y el número de avisos
nuevos, la lista **agrupada por día** ("Hoy", "Ayer", la fecha) como una
crónica, y una tarjeta por aviso con el color de su tipo como franja e
insignia (`tone` en `TYPE_META`: oro, rojo, cal, gris). El botón de cada aviso
va en amarillo, como en el resto de la app pública. En el teléfono, el ícono
sube al renglón de la etiqueta: como columna le quitaba ~50 px a cada renglón.
La etiqueta roja va aclarada porque el `--live` puro daba 3.98:1 contra la
tarjeta; la franja sí lleva el rojo puro.

Las organizaciones de cada quien son **las mismas que ya devuelve
`/auth/me`**: donde es miembro activo, o dueño por `owner_user_id`. La cuenta de
administrador de la plataforma no es la excepción: aunque pase todas las
guardas, en su bandeja solo ve las organizaciones de las que es miembro. Si no,
le llegaría el aviso de cada liga de la plataforma.

### Quién ve cada aviso de una organización

**Lo que había, verificado el 2026-09-24:** la bandeja se leía con una sola
guarda por organización, sin mirar de qué trataba el aviso.

- La del **equipo** pedía `ver` (`teamViewRequired`). El coach y el editor de
  roster —que no entran a ningún libro de dinero— leían cargos, cuotas vencidas
  y avisos como "Juan Pérez reportó un pago de $800": un nombre del padrón con un
  monto. Es justo lo que `utils/orgRoles.js` dice que `ver` no debe traer.
- La de la **liga** pedía `estructura` (`leagueOwnerRequired`). El tesorero de la
  liga no veía "Un pago espera tu confirmación", que va dirigido a él, y el
  editor de partidos no veía "Falta capturar un marcador", que es su trabajo.

No hubo exposición real (los dos libros tenían 0 movimientos), pero al juntar
todo en una sola lista había que decidirlo. **Cada tipo de aviso lleva el
permiso de su tema**, y lo ve quien tenga ese permiso en esa organización
(`PERMISO_POR_AVISO` en `utils/bandeja.js`):

| Tipo | Llega a | Permiso | En la liga lo ven | En el equipo lo ven |
|---|---|---|---|---|
| `billing_charge_new`, `billing_payment_recorded`, `billing_charge_voided`, `billing_payment_rejected`, `billing_due_soon`, `billing_overdue` | equipo | `cobranza_liga` | — | dueño, admin, tesorero |
| `team_payment_reported` | liga | `cobranza_liga` | dueño, admin, tesorero | — |
| `player_payment_reported`, `player_billing_due_soon`, `player_billing_overdue` | equipo | `cuotas_club` | — | dueño, admin, tesorero |
| `score_reminder`, `match_not_started` | liga | `marcadores` | dueño, admin, editor | — |
| `broadcast_added` | liga | `estructura` | dueño, admin | — |
| `league_approved`, `league_unapproved`, `league_publish_declined`, `league_verified`, `league_unverified` | liga | `perfil` | dueño, admin | — |
| `team_claimed`, `org_admin_claimed`, `org_member_left` | liga o equipo | `miembros` | dueño, admin | dueño, admin |
| `league_team_invite` | liga o equipo: el que administra al equipo | `participacion` | dueño, admin | dueño, admin |
| `league_team_answer` | liga | `participacion` | dueño, admin | — |

Un tipo que no esté en la tabla **solo lo ven los dueños**. Falla cerrado, pero
no invisible: un aviso nuevo que alguien olvidó clasificar sigue llegando a
alguien, y no se le cuela a un coach.

Los endpoints de antes (`GET /notifications/league/:id`,
`GET /notifications/team/:id` y sus dos `…/read`) **se retiran**. No bastaba con
esconder la cuadrícula: el coach podía seguir leyendo la bandeja del equipo
llamando a la API directamente.

### Los avisos de lo que sigues

"Seguir" es una fila de `push_subscriptions` con `user_id`: un partido, un
equipo dentro de una liga, o una liga entera. La tabla se llama así porque nació
para el push; renombrarla sería una migración que no cambia nada de lo que hace.

| Aviso | Casilla del menú | De dónde sale | Cuándo aparece |
|---|---|---|---|
| Próximo | `notify_upcoming` | Se **calcula al leer**, con la hora del partido | Una hora antes de `match_date` |
| En vivo | `notify_live` | Se **calcula al leer** | A la hora de `match_date` |
| Marcador final | `notify_final` | Se **calcula al leer** con dos horas que sí se **guardan** en `match_events`: cuándo quedó completo el marcador y cuándo se le dio "Finalizar" | Cuando el partido **terminó y tiene marcador** (`gradable_at`, ver abajo) |
| Cambio de fecha o sede | `notify_changes` | Se **guarda** en `match_events` al editar un partido que todavía no ocurre | Al guardar el cambio |

**Por qué "próximo" y "en vivo" se calculan y no se guardan:** la bandeja se lee
cuando la abres, así que basta con comparar la hora del partido contra la hora
de ahora. **No dependen del cron**, que es justo lo que tiene detenido al push
(pasa cada ~4 horas, ver "Cadencia del cron"). Y si la fecha del partido cambia,
el aviso se mueve con ella sin tocar ninguna fila — regla 4 de `CLAUDE.md`.

**Por qué los eventos de `match_events` sí se guardan:** importa *cuándo* pasó
(el marcador se puede capturar dos días después del partido) y el dato de antes
ya no existe (la fecha vieja se sobrescribió; `status` no dice desde cuándo es
`'finished'`). Se guarda **un registro por partido**, no una
copia por seguidor: quien sigue una liga como ONEFA vería avisos de sus 133
partidos, y con copias eso se multiplicaría por cada persona que la sigue. El
texto se arma **al leer** con los datos de hoy: si un marcador se corrige, el
aviso dice el corregido.

Tres reglas de armado:

- **Solo lo que pasó desde que empezaste a seguir** (`created_at` del
  seguimiento) y dentro de los últimos 30 días. Seguir a un equipo a media
  temporada no te vacía su historial en la bandeja. Por eso guardar las
  preferencias **conserva** el `created_at` original en vez de reiniciarlo.
- **Un aviso por partido y por tipo**, aunque sigas el partido y además a su
  equipo. De los cambios de fecha o sede se enseña solo el último de cada
  partido: los anteriores ya no son verdad.
- Solo cuentan los seguimientos con `in_app` distinto de `FALSE`, y nunca un
  partido en borrador.

### Cuándo terminó un partido: `gradable_at`

Definido el 2026-09-27. **Lo que había:** "Marcador final" se guardaba en cuanto
el marcador pasaba de incompleto a completo. Pero el organizador sube el
marcador **parcial** mientras el partido sigue (lo dice `utils/scoring.js`), así
que el primer 7–0 del primer cuarto ya avisaba "Marcador final". Medido en
producción ese día: 3 de los 14 marcadores de ONEFA se capturaron durante el
partido. Las predicciones, en cambio, nunca calificaron con eso: esperan a
`MATCH_IS_FINAL_SQL`. Con los avisos de predicción en la misma bandeja, las dos
cosas iban a decir cosas distintas del mismo partido.

Ahora hay **una sola hora de "el partido terminó"**, y la usan el aviso de
marcador final y el de tu predicción (`MATCH_GRADABLE_AT_SQL` en
`utils/scoring.js`). Solo existe si el partido ya es calificable
(`MATCH_GRADABLE_SQL`, el mismo criterio que reparte los puntos), y es la más
tardía de dos:

| Hora | De dónde sale |
|---|---|
| Cuándo quedó completo el marcador | El evento `final_score`. Si el partido se importó ya con marcador y no tiene evento, `matches.created_at` |
| Cuándo terminó | Con `status = 'finished'`: el último evento `finished`, que se guarda cuando el estado **pasa** a `'finished'` (`PUT` o `PATCH …/status`). Si no hay evento —un partido viejo, o importado ya terminado—, `match_date` + la ventana de la categoría. Con auto-status: `match_date` + la ventana |

El evento `final_score` se sigue guardando igual; lo que cambió es que ya no
basta para avisar. Se agregó `finished` y no se reusó `final_score` porque son
dos cosas que pasan a horas distintas, y la bandeja necesita las dos.

### Los avisos de tus predicciones

Definido el 2026-09-27. Votar no es seguir: hasta aquí, quien solo predecía —el
único usuario que no administra nada, y la función con más uso real (36 personas
y 1,778 predicciones en ONEFA al 2026-09-27)— no recibía nada en su bandeja.
Tenía que ir al calendario a ver si acertó y en qué lugar iba.

Es un **tercer origen**, `prediction`, junto a `organization` y `follow`. Igual que
"próximo" y "en vivo", **se calcula al leer**: no hay tabla nueva ni una fila por
aviso, y si un marcador se corrige, el aviso dice lo que vale ahora (regla 4).
No hace falta seguir nada: basta con haber votado.

| Tipo | Qué dice | Cuándo aparece |
|---|---|---|
| `prediction_result` | "✅ Acertaste · +2 pts" o "❌ No se dio", con el marcador y cuánta gente votó como tú | Por cada partido que votaste, en su `gradable_at`. Los amistosos no, porque no reparten puntos |
| `prediction_round` | "Jornada 4: acertaste 9 de 14 · +9 pts · vas 4.º de 36 (↑2)", más una línea por cada quiniela tuya | Al cerrar una jornada en la que votaste |
| `prediction_reminder` | "Te faltan 6 partidos de la Jornada 5 · el primero empieza el viernes 18:00" | 24 horas antes del primer partido de una jornada, en un calendario donde ya votaste. Se quita solo cuando votas todos o cuando ya no queda ninguno por empezar |
| `prediction_new_matches` | "Partidos nuevos para predecir: se agregaron 6, PLAYOFFS (4) y SEMIFINAL (2)" | Cuando la liga agrega partidos a un calendario donde ya votaste (ver "Partidos nuevos para predecir", abajo). Se quita igual que el recordatorio |

Si sigues un partido **y** lo predijiste, llega un solo aviso: el de tu
predicción, que ya trae el marcador. Es la misma regla de "un aviso por
partido" de lo que sigues.

Si acertaste y una tienda le puso premio a ese partido, el aviso lo trae debajo
del marcador, en `data.prizes`. Es el mismo aviso, no uno nuevo (ver "Premios
por acertar").

**El ranking de un aviso es el del calendario.** "El ranking" no existe en la
base: es la lista de partidos que manda el calendario que estás viendo
(`/predictions/ranking?matchIds=`). En la práctica esa lista es **una rama**
(`TournamentPage`) o, en el modelo viejo sin ramas, **una categoría**
(`CalendarPage`). El aviso usa ese mismo alcance: la rama del partido, o su
categoría si no tiene rama. ONEFA es uno solo, la rama Varonil del Colegial
Universitario.

**La jornada** es `week_label`, y si un partido no tiene, su fecha. Una jornada
**cierra** cuando todos sus partidos ya jugados (`match_date` en el pasado) son
calificables. Un partido pospuesto a una fecha futura no la detiene; uno jugado
y sin marcador sí, igual que detiene la tabla de posiciones. La hora del corte
es el `gradable_at` más tardío de la jornada; si después se juega el pospuesto,
el corte se recorre y el resumen se actualiza.

**El lugar se calcula repitiendo el ranking en cada corte** (`utils/rankingPredicciones.js`):
los puntos de lo que ya calificaba en ese momento, las predicciones hechas
hasta entonces y el mismo desempate de la pestaña Ranking. Tres decisiones:

- **Un empate exacto comparte lugar.** El lugar es 1 más los que van
  estrictamente arriba. Antes la lista pintaba `i + 1`, y dos personas con los
  mismos puntos, aciertos, calificadas y total salían 3.º y 4.º en un orden que
  la base no garantiza. Desde este cambio la lista y la imagen del ranking
  muestran el mismo número que el aviso (`position` en la respuesta), o se
  contradirían.
- **Participantes** son quienes tienen al menos una predicción que cuenta en
  ese alcance hasta ese corte, como en la lista pública. En una quiniela, sus
  miembros, como en su ranking.
- **Los hitos** comparan el lugar del corte anterior con el de ahora. Avisan al
  **subir** al top 10, al top 3 o al 1.º —el mejor umbral cruzado, y solo si hay
  más participantes que el umbral: un top 10 entre ocho personas no es nada—, y
  cuando **te quitan el 1.º**, aunque no hayas votado esa jornada. Bajar del
  top 10 o del top 3 no se avisa. El hito es el título del resumen; el del
  calendario va antes que el de una quiniela.

**Por qué el recordatorio no se manda a todos:** solo sale en un calendario
donde ya votaste. Quien nunca predijo no lo pidió, y el recordatorio le
llegaría cada semana por cada liga que sigue.

**Cuánto cuesta calcularlo al leer.** El balón pregunta en cada cambio de
página, así que esto corre seguido. Tus alcances son los calendarios donde
votaste algún partido de los últimos 60 días, y de ellos se traen todos los
partidos y todas las predicciones, porque tu lugar depende de los demás.
Medido contra ONEFA el 2026-09-27, desde una computadora en México: 133
partidos en ~220 ms y 1,778 predicciones en ~140 ms. Todo lo demás (el
ranking repetido en cinco cortes para 36 personas) es JavaScript sobre esas
filas. Si una liga llegara a decenas de miles de predicciones por rama, lo
primero sería dejar de repasarlo en `/mine/unread` y contar solo lo nuevo.

**Al desplegar** no se inventa un punto de partida: quien votó la jornada 4 de
ONEFA (25 y 26 de septiembre) y no ha abierto su bandeja verá esos resultados
como nuevos. Es exactamente lo que se quiere que vea. Quien sí la había abierto
después del cierre no los vio contar en el balón, porque la marca decía que ya
los había visto; se arregló el 2026-09-28 (ver "Lo nuevo y el numerito del
balón").

#### Partidos nuevos para predecir

Definido el 2026-11-09, a pedido de Alfredo. La noche del 7 de noviembre agregó
seis partidos a ONEFA —las dos semifinales de una conferencia y los cuatro
cuartos de final de la otra— y de las 38 personas que predicen ahí, 37 no habían
votado ninguno dos días después. Nada les avisó: cinco no tienen fecha, y el
recordatorio de "te falta votar" se ancla en la hora de los partidos, así que no
los cubre. El sexto sí aparecía, pero dentro del recordatorio de PLAYOFFS
**fechado el 5 de noviembre**, tres días antes de existir: ONEFA usa esa etiqueta
para los cuartos de las dos conferencias, que se juegan con una semana de
diferencia, y la jornada ya tenía su hora.

Ahora, cuando aparecen partidos en un calendario donde ya votaste, llega un
aviso: *"Partidos nuevos para predecir — se agregaron 6 partidos: PLAYOFFS (4) y
SEMIFINAL (2)"*. Como los otros tres, se calcula al leer.

- **Cuándo aparece un partido: al crearse, o al publicarse si nació borrador.**
  El Excel a nivel torneo importa borradores, y "Publicar" o "Publicar todos"
  los saca cuando la liga decide, a veces días después: es entonces cuando la
  afición los ve. Esa hora no se podía saber después —`is_draft` no dice desde
  cuándo es falso—, así que publicar deja un evento `published` en
  `match_events`, como `finished`. Si un partido vuelve a borrador y se publica
  otra vez, cuenta la última.
- **Una tanda, un aviso.** La liga carga los partidos uno por uno: los seis de
  ONEFA fueron seis guardados en cinco minutos. Los que aparecen con menos de 3
  horas entre uno y otro son una tanda, y la tanda es un aviso, con la hora del
  último. Si la liga agrega otro dentro de esas 3 horas, el aviso lo suma y
  vuelve a contar como nuevo.
- **Solo lo que apareció después de tu primer voto en ese calendario.** Es la
  regla de "desde que empezaste a seguir": quien empieza a predecir a media
  temporada ya vio el calendario que había.
- **Cuenta lo que todavía puedes votar.** Ni amistosos, ni lo que ya votaste, ni
  lo que ya empezó; un partido sin fecha sí, porque se vota hasta que lo marcan
  En vivo (ver "Partidos con fecha por definir"). Un partido que se cargó ya
  jugado —un resultado que faltaba— nunca entra. El número baja conforme votas,
  y el aviso se quita solo cuando ya no queda nada, como el recordatorio.
- **Lleva al calendario, en la jornada del primero que te falta**: el más
  próximo; los que no tienen fecha van al final.
- **El recordatorio ya no cuenta un partido que apareció después de su hora.**
  Un aviso no puede recordar lo que todavía no existía, y ese partido ya lo
  anuncia el aviso de partidos nuevos con su hora de verdad. En ONEFA eso quita
  el recordatorio de PLAYOFFS fechado el 5 de noviembre: lo que decía ya va en
  el aviso del 7.

Lo que no cubre: el único de los seis con fecha (PUMAS UNAM CU vs BURROS BLANCOS
IPN, el 15 de noviembre) no tendrá su recordatorio de 24 horas el 14, porque la
jornada PLAYOFFS ya tuvo el suyo antes de los cuartos de la otra conferencia.
Antes de este cambio tampoco lo tenía. Lo que sí tiene es el aviso de partidos
nuevos, que sigue en la bandeja hasta que lo votes o empiece.

**Al desplegar**, quien predice en ONEFA y no ha votado esos seis verá el aviso
como nuevo, con la hora del último que se agregó (el 7 de noviembre a las
23:57). Es lo que se quiere que vea.

### Lo nuevo y el numerito del balón

Lo leído es **de cada persona**, no de la organización. Hoy `notifications.read_at`
es una sola marca por aviso: si un administrador lo abre, queda leído para todos
los de su organización. En una bandeja personal eso no tiene sentido, así que
cada usuario guarda **hasta dónde ya vio** (`users.notifications_seen_at`). Un
aviso es nuevo si su hora es posterior a esa marca y no está en el futuro; abrir
"Mis notificaciones" la mueve a ahora. `read_at` se queda en la tabla (regla 8)
pero deja de usarse.

**Si moverla falla, la pantalla no dice nada** (2026-11-08). La lista ya está en
pantalla; el balón no se pone en cero, porque el evento que lo hace sale solo
cuando el servidor guardó la marca, y lo nuevo vuelve a salir como nuevo en la
próxima visita, que es cuando se vuelve a marcar. Antes las dos llamadas
compartían un solo manejo de error, y si se iba la señal justo después de
cargar salía "No se pudieron cargar tus notificaciones" encima de la lista ya
cargada.

**"Ahora" es la hora de la base, no la del servidor.** Los avisos, los eventos
y la marca los fecha Postgres; si el reloj de Node va atrasado, lo recién creado
parece del futuro y no cuenta como nuevo. Lo encontró la suite e2e: Neon iba
tres segundos adelante de la máquina local, y el balón decía 0 con dos avisos
recién llegados.

La marca arranca **en el momento de la migración** para todos los usuarios que
ya existen. Si arrancara vacía, cada administrador amanecería con todos sus
avisos viejos contados como nuevos.

**Un aviso calculado puede nacer con una hora del pasado, y la marca sola no lo
ve.** Los de organización son filas que nacen a la hora que dicen. Los de lo que
sigues y los de tus predicciones se calculan al leer, y su hora es la de **lo
que pasó** —el fin del partido, el cierre de la jornada—, no la de cuándo
empezaron a existir. Casi siempre coinciden. Dejan de coincidir cuando algo
destraba un aviso después:

- se pospone el partido jugado y sin marcador que detenía una jornada: la
  jornada cierra con la hora de su último partido calificado, que puede ser de
  hace días;
- se corrige la fecha de un partido que ya tenía marcador, o se publica tarde
  un borrador;
- se despliega un tipo de aviso nuevo: todos los de los últimos 30 días
  aparecen de golpe, cada uno con su hora de entonces.

El último es el que se vio el 2026-09-28. La jornada 4 de ONEFA cerró el sábado
26 a las 19:00 y metió a Alfredo al top 10; los avisos de predicciones se
desplegaron el domingo en la noche. Su marca ya era posterior al cierre, así
que el aviso nació "ya visto" y el balón no lo contó.

Por eso, además de la marca, la bandeja **recuerda qué avisos calculados había
cuando la abriste** (`users.notifications_seen_keys`, la `key` de cada uno). Un
aviso calculado es nuevo si su hora es posterior a la marca **o** si no estaba
entre esos. Tres detalles:

- **Se guardan todos los calculados, no solo los 100 que enseña la lista.** Si
  se guardaran solo esos, el día que uno de en medio desaparece —votaste y se
  quitó el recordatorio— el que entra por abajo parecería nuevo sin serlo.
- **Los de organización siguen solo con la marca.** La única forma de que uno
  aparezca tarde es ganar un permiso —entrar a una organización, subir de
  rol—, y eso no debe prender el balón con toda la historia de la organización.
  Un mensaje de CFBAMX a una persona, también: es una fila que nace a la hora
  que dice, y su `key` nunca está entre los calculados guardados, así que sin
  esta regla contaría como nuevo para siempre.
- **`NULL` es "no has abierto la bandeja desde este cambio"**: cuenta solo la
  marca, como antes. Llenarla al migrar habría costado calcular la bandeja de
  todos los usuarios, y dejarla vacía (`{}`) habría contado como nuevos todos
  sus avisos calculados.

Una `key` es un nombre: cambiar cómo se arma (`round-…`, `prediction-…`) hace
que ese tipo cuente como nuevo una vez para todos. Lo mismo, a propósito, un
tipo de aviso nuevo.

El balón amarillo de la barra de arriba enseña **cuántos avisos nuevos hay**
(hasta "9+"). Se actualiza al abrir la app, al cambiar de página y al volver a
la pestaña. **No pregunta cada tantos minutos**: una consulta con la app abierta
pero quieta despertaría a Neon sin que nadie la esté usando, y el plan gratuito
tiene 100 horas de cómputo al mes.

### Seguir un partido

- El botón dice **"Seguir este partido"** en la página del partido y **"Seguir a
  {equipo}"** en la del equipo; ya siguiéndolo, **"✓ Siguiendo"**.
- El menú conserva las cuatro casillas, ahora como *qué quieres ver en Mis
  notificaciones*. La parte de canales (bandeja o push) solo aparece con el push
  encendido.
- "Partidos que sigo" **duplicaba "Mi cartelera"**: las dos leían los mismos
  seguimientos (`routes/board.js`). Se va, y lo que tenía de propio pasa a la
  cartelera: la etiqueta "✓ Siguiendo" y el botón "Dejar de seguir" en los
  partidos que sigues directamente. En los que están ahí porque sigues a su
  equipo, la etiqueta dice "Sigues a {equipo}" y se deja de seguir desde la
  página del equipo. El "Dejar de seguir" de antes, en esos partidos, no hacía
  nada: borraba un seguimiento de partido que no existía.

### El push, en pausa

Apagado en producción desde el 2026-09-24, para no tener a la vista algo que no
está terminado: casi nunca llega a tiempo (el cron pasa cada ~4 horas) y hay 0
dispositivos con push activado.

- **Un solo interruptor, en el backend**: `PUSH_NOTIFICATIONS=on`. Sin la
  variable, apagado — producción queda apagada sin tocar Render, y en local se
  prende en el `.env`. El frontend lo pregunta a
  `GET /api/notifications/push-status` en vez de tener su propia variable: con
  dos interruptores se podría encender el botón y olvidar el backend, y la gente
  se suscribiría a avisos que nunca llegan.
- **Con el push apagado:** no sale ningún push (ni los del cron ni los de
  guardar un partido), `/subscribe` guarda el seguimiento sin dispositivo, el
  menú no ofrece el canal y el navegador nunca pide permiso.
- **Lo que se queda:** el service worker (también es el que deja capturar sin
  señal), las llaves VAPID, las filas de `push_subscriptions` (son los
  seguimientos) y el cron (del que dependen la mensualidad y los avisos a la
  liga).
- **Volver a encenderlo no manda nada viejo**: el cron solo mira partidos dentro
  de un margen de 4 horas, y los avisos de guardar solo salen cuando alguien
  edita. Antes de encenderlo está la lista de `PD-02` en `docs/PENDIENTES.md`.
- **Cuando vuelva, leerá del mismo registro** que la bandeja: un aviso se guarda
  una vez y cada canal lo entrega.

### Un mensaje de CFBAMX a una persona

Definido el 2026-12-01. Con la temporada 2026 de ONEFA terminó su ranking de
predicciones, y Alfredo quiso que a quien lo ganó le llegara un aviso: que la
felicitara, que se ganó los guantes que se prometieron, cuándo sale la
publicación y a qué WhatsApp escribir para recibirlos. La bandeja ya era de cada
persona, pero no tenía cómo: `notifications` solo guardaba avisos para una liga o
un equipo, y a un aficionado solo le llegaban los que se calculan solos.

**Nada lo manda solo.** Es decisión de Alfredo: cada premio será distinto, y
también la forma de contacto, así que no hay un aviso de "ganaste el ranking" que
salga al cerrar cada torneo. Lo que se agregó es genérico —un mensaje de CFBAMX a
una cuenta— y el texto lo escribe quien lo manda, cada vez.

- **Dónde vive.** Una fila de `notifications` con `recipient_type = 'user'` y
  `recipient_id` igual a la cuenta (`users.id`), tipo `platform_message`. Se sumó
  `'user'` al CHECK en vez de hacer otra tabla: es el mismo registro de avisos, y
  Panel Admin → Notificaciones lo cuenta sin nada más.
- **Quién lo lee.** Solo esa persona. La bandeja lo trae con `origin: 'platform'`,
  de "CFBAMX" y con su logo. Ni sus organizaciones ni el admin de CFBAMX lo ven en
  la suya.
- **Cómo se ve.** "PARA TI" (📣, oro), con su propio ícono si lo trae (🏆 en el
  del premio) y, si lo trae, un botón con su texto. El botón solo puede llevar a
  `https://wa.me/…` o a una pantalla de la app, porque se vuelve `href` en la
  bandeja de alguien. Se revisa tres veces: al mandarlo (`utils/mensajeDeCfbamx.js`),
  al leerlo y al pintarlo. El de WhatsApp abre en otra pestaña, como "Enviar por
  WhatsApp" de las invitaciones.
- **Lo nuevo.** Cuenta por la marca, como los de organización (ver "Lo nuevo y el
  numerito del balón").
- **Cómo se manda.** Con `backend/scripts/mandar-mensaje.mjs <mensaje.json> --para <id>`.
  - Simula por defecto (regla 3): dice cómo se ve y a quién le llega, con su
    nombre, su fecha de alta y cuántas predicciones tiene. Así no se confunden dos
    cuentas con el mismo nombre, que en ONEFA las hay.
  - Con `--apply` lo manda; con `--quitar --apply` lo quita.
  - La cuenta va en `--para` y no en el archivo. Así el mismo texto le llega
    primero a quien lo escribe, que lo revisa en su celular, y después a quien es.
  - No escribe nada si la base todavía no acepta `'user'`.
- **Una clave por mensaje.** La misma clave a la misma persona es el mismo
  mensaje: mandarlo otra vez corrige el texto y conserva su fecha, así que no
  vuelve a salir como nuevo.
- **El texto no va en el repositorio**, que es público: lleva datos de contacto.
  Va en un `.json` fuera del repo —el primero vive en `cfbamx/premios/`— y en la
  base solo queda en el aviso.
- **Borrar la cuenta lo borra** (`DELETE /admin/users/:id`). `recipient_id` no
  tiene llave foránea, y sin eso quedaría huérfano con datos personales.

Fuera de esta versión:

- **Escribirlo desde el Panel Admin.** Hoy se manda con el script; un formulario
  tendría sentido si se vuelve frecuente.
- **Que avise por push o por correo.** Le llega cuando abre la app: el push está
  en pausa (PD-02) y el correo, apagado en producción (PD-38).

### Endpoints — `routes/notifications.js`

| Método | Ruta | Qué hace |
|---|---|---|
| GET | `/api/notifications/mine` | "Mis notificaciones": `{ items, seen_at, unread }` |
| GET | `/api/notifications/mine/unread` | Solo `{ unread }`, para el balón |
| POST | `/api/notifications/mine/seen` | Mueve `notifications_seen_at` a ahora |
| GET | `/api/notifications/push-status` | `{ enabled }`. Público |
| POST | `/api/notifications/subscribe` · `/check` · `/unsubscribe` | Seguir, leer y dejar de seguir (sin cambios de contrato) |
| POST | `/api/notifications/unfollow-match` | Dejar de seguir un partido; ahora lo usa la cartelera |

Se retiran `GET /notifications/league/:id`, `GET /notifications/team/:id`,
`POST /notifications/league/:id/:notifId/read`,
`POST /notifications/team/:id/:notifId/read` y
`GET /notifications/followed-matches`.

### Fuera de esta versión

- **Push de cobranza.** Cada libro necesita su propio diseño (a quién, a qué
  hora, con qué plazos), y una pieza que no existe: un registro de dispositivos
  por persona, separado de lo que sigue. Hoy `push_subscriptions` mezcla las
  dos cosas.
- **Avisos a la familia que paga una cuota.** No tiene cuenta; su canal hoy es
  el WhatsApp que manda el tesorero.
- Marcar leído aviso por aviso, o borrar avisos.
- Correo.
- **Apagar los avisos de predicción.** Salen de algo que hiciste tú (votar), y
  no hay dónde poner la casilla: no son un seguimiento. Si estorban, la
  salida es una preferencia por persona, no por partido.
- Otras ideas que se evaluaron el 2026-09-27 con datos que ya existen, y que
  quedaron para después: rachas ("llevas 5 aciertos seguidos"); "alguien se
  unió a tu quiniela" (`pool_members.joined_at`); "este partido se transmite
  por X" a quien lo sigue (`match_broadcasts`, hoy solo le llega a la liga); el
  récord en el marcador final ("ganó y va 5–1"); un resumen de jornada para
  quien sigue una liga entera en vez de un aviso por partido; campeón o
  clasificado (ya hay datos: ONEFA tiene su competencia configurada y, desde
  el 2026-11-01, su bracket de playoffs); y, para la liga, la actividad de su afición ("Jornada 5: 312
  predicciones de 36 aficionados") y sus hitos de seguidores.

## Respaldos

Hasta el 2026-09-23 **no había ninguno propio**. Lo único era la restauración a
un punto en el tiempo de Neon, que en el plan gratuito cubre **6 horas**: un
borrado malo que se notara al día siguiente ya no tenía vuelta. El plan
gratuito permite además **un solo** snapshot manual y ningún respaldo
programado.

Lo que hay que proteger es poco pero no se repone: las predicciones del
concurso de ONEFA (1,663 el 2026-09-23) y su calendario. El riesgo realista no
es que Neon pierda la base, sino un error propio: en una semana este proyecto
encontró dos `ON DELETE CASCADE` que borraban de más con un solo clic.

Por eso son **dos capas**, y cada una cubre lo que la otra no:

| Capa | Qué hace | Cuándo | Dónde queda | Protege de |
|-|-|-|-|-|
| Ramas de Neon | Crea `respaldo-AAAA-MM-DD` desde `production` y conserva las 4 más recientes | Lunes 06:00 (México), `.github/workflows/respaldo.yml` | Dentro de Neon | Un error propio que se note hasta ~4 semanas después |
| Archivo | `pg_dump`, verificado y **restaurado de prueba** | Cada 4 semanas, lunes 10:00, en la computadora de Alfredo | `Documentos\cfbamx-respaldos` | Perder la cuenta o el proyecto de Neon |

### Las ramas semanales

Una rama de Neon es una copia instantánea (copy-on-write): no copia datos y no
sale de Neon, así que **ningún dato personal pasa por GitHub**. Nace sin
compute, así que no gasta horas de cómputo mientras nadie la consulte.

- **Los logs de GitHub Actions de un repo público son públicos.** El workflow
  nunca imprime una respuesta completa de la API, solo campos elegidos con
  `jq`: la respuesta de crear una rama puede traer cadenas de conexión con
  contraseña.
- **La llave de API es de proyecto** ("project-scoped"): puede crear y borrar
  ramas, pero **no puede borrar el proyecto**. Una llave personal o de
  organización guardada en GitHub sería mucho más poder del que esto necesita.
- **Nada caduca solo.** Neon permite ponerle fecha de expiración a una rama, y
  no se usa a propósito: GitHub apaga los workflows programados tras 60 días
  sin actividad en el repo, y con expiración, un workflow apagado terminaría
  borrando todos los respaldos. Aquí una rama vieja solo se borra **después**
  de que la nueva existe, nunca por debajo de 4, y solo si se llama
  exactamente `respaldo-AAAA-MM-DD` y cuelga de `production`.
- Si faltan los secretos, **falla** (a diferencia de `cron.yml`, que avisa y
  sale sin error): corre una vez por semana, así que el correo de GitHub no es
  ruido.

Cuenta contra los límites del plan gratuito: 10 ramas por proyecto (con
`production`, `desarrollo-local` y 4 respaldos quedan 4 para ramas de prueba) y
512 MB de almacenamiento. El resumen de cada corrida dice cuántas ramas hay y
cuánto pesa producción.

### El archivo cada 4 semanas

`backend/scripts/respaldo-local.mjs`. Es de **solo lectura** contra
producción: `pg_dump` con `default_transaction_read_only`, sin importar
`config/db.js` (que correría las migraciones).

- **Cuenta y respalda el mismo instante.** Los conteos de filas y `pg_dump`
  comparten un snapshot (`pg_export_snapshot()` + `--snapshot`), así que
  cuadran exactos aunque producción reciba escrituras en medio.
- **`--probar` lo restaura de verdad**: crea una base temporal en la rama
  `desarrollo-local`, le hace `pg_restore`, compara tabla por tabla contra
  producción y la borra al final, aunque algo falle en medio. Un respaldo que
  nunca se restauró no está probado. La tarea programada siempre corre con
  `--probar`.
- **`verify-full`, no `require`.** `libpq` en Windows no encuentra los
  certificados raíz del sistema; en vez de bajar a `require`, que cifra pero no
  comprueba con quién habla, el script le pasa las raíces que trae Node.
- **Se niega a escribir dentro del repo**, que es público: el archivo lleva
  correos, contraseñas cifradas y, el día que haya padrón, CURP de menores. Y
  escribe a un `.parcial` que solo se renombra si todo salió bien.
- **`pg_dump` tiene que ser 18 o mayor**, igual que Neon. Se usan los
  binarios oficiales de EDB (el zip, no el instalador) con solo `pg_dump`,
  `pg_restore`, `psql` y sus DLL, en `%LOCALAPPDATA%\Programs\pgsql18`: sin
  servicio y sin permisos de administrador.

La tarea es **CFBAMX - respaldo de produccion** en el Programador de tareas, con
"ejecutar en cuanto sea posible" si la computadora estaba apagada a esa hora.
**No manda correo si falla**: lo que pasó queda en
`Documentos\cfbamx-respaldos\bitacora.txt`, que hay que mirar en la revisión
semanal.

### Cómo se restaura

- **Recuperar filas sueltas**, que es lo más probable (un borrado malo): a la
  rama de respaldo se le agrega un compute desde la consola de Neon, o se
  restaura el archivo en una base aparte (`pg_restore --no-owner
  --no-privileges --dbname <base> archivo.dump`), y se copian solo las filas
  perdidas. El script ya hace exactamente eso en cada `--probar`.
- **Regresar producción entera a un respaldo**: Neon permite restaurar una
  rama a partir de otra. **No se ha ensayado aquí**; antes de hacerlo sobre
  `production` hay que probarlo sobre una rama de prueba.

## Estructura

```
lifa-app/
  backend/
    src/
      config/db.js          Conexión a Postgres, candado contra producción y arranque del
                              esquema: cómo se corre un paso y qué pasa si falla
      config/schema/        El esquema completo, en archivos numerados en el orden en que se
                              fue creando (ver "El esquema, por partes")
      config/consultas.js   db.prepare y db.transaction por dentro: la traducción de `?` a `$n`
                              y la transacción de verdad (ver "La ficha de un equipo")
      config/avisoDeArranque.js  Le manda a Sentry lo que falló al arrancar (ver "Cuando falla
                              un paso del arranque")
      middleware/
        auth.js              JWT: firmar y verificar tokens (authRequired), y rechazar el
                              que se firmó antes de un cambio de contraseña
        ownership.js         Verifica que el usuario sea dueño de la liga/equipo que intenta editar
        rateLimit.js         Límite de intentos en login/registro (fuerza bruta)
      routes/
        auth.js              Registro, login, /me (incluye las ligas y equipos que administra el usuario)
                              y recuperar la contraseña con un código por correo — ver
                              "Recuperar la contraseña"
        leagues.js           Lectura pública: ligas, categorías, calendario, partidos
        manage.js            Junta lo que una liga y un equipo administran de lo suyo
                              (`/api/manage`). Las rutas viven por tema en manage/:
          structure.js       Categorías, ramas, conferencias y grupos; quién juega en cada rama
          matches.js         Partidos, uno por uno, y a quién se le avisa
          matchImport.js     Los partidos que entran por Excel
          teams.js           La ficha de un equipo (con o sin liga, ver "Equipos independientes")
          venues.js          Sedes
          competition.js     Fases, clasificación, tabla, modo ONEFA y títulos
          shared.js          Lo que usan varios de ellos
        organizations.js     Medio/Tienda/Clínica/Marca (registro genérico) + directorio
                              público de las publicadas (liga y equipo tienen su propio
                              flujo) + listar/quitar administradores de cualquier
                              organización — ver "Organizaciones: publicar y verificar"
        upload.js             Subida de imágenes a Cloudinary
        leagueInvites.js     Una liga invita a un equipo que ya existe, y contesta quien lo
                              administra — ver "Un equipo vive en varias ligas"
        invites.js           Invitaciones de un solo uso: entregar un equipo a otro usuario
                              (reemplaza al representante), o sumar un administrador más a una
                              liga/equipo (org_admin, agrega sin reemplazar a nadie)
        admin.js             Endpoints exclusivos para role = 'admin' (incluye publicar y
                              verificar ligas y organizaciones)
        notifications.js     "Mis notificaciones" (una bandeja por persona), seguir partidos,
                              el interruptor del push y el endpoint /trigger del cron
                              (dos cadencias en un endpoint) — ver "Notificaciones" y
                              "Cadencia del cron"
        players.js           Roster por equipo+rama: alta manual, plantilla de Excel (logos vía
                              exceljs), foto/CURP por jugador, stats de partido, PASE DE LISTA
                              (leer, marcar y el acumulado) y tarjeta pública
        billing.js            Cobranza liga → equipos (ver sección "Cobranza")
        playerBilling.js     Cuotas equipo → jugadores + estado de cuenta público del papá
                              (sin sesión, token en la URL) — ver "Cuotas del club"
        predictions.js       Votar quién gana, resumen por partido y ranking del
                              calendario — ver "Predicciones y quinielas"
        pools.js             Quinielas privadas por código de invitación — misma sección
        board.js             "Mi cartelera": junta en una lista los partidos que le
                              interesan al usuario (sigue el partido, sigue a su equipo,
                              o predijo). No tiene tabla propia — es una
                              vista derivada de push_subscriptions + predictions, y es
                              historial: el partido se queda ahí después de jugarse
        broadcasts.js        Un medio publicado y verificado se suma solo a un partido
                              y pone su link — ver "Transmisiones"
        products.js          Inventario por organización — ver "Tiendas y bot de WhatsApp"
        bot.js               Webhook de WhatsApp: responde a clientes de una tienda con
                              su inventario, vía Claude — misma sección. CONSTRUIDO PERO
                              NO CONECTADO (faltan las credenciales)
        track.js             Un solo POST público, sin sesión, con lista CERRADA de tres
                              eventos (home_view, sponsor_impression, sponsor_click).
                              Es el medidor de patrocinadores; alimenta las métricas de
                              /admin. El visitor_id es un id al azar de localStorage,
                              no un dato personal. Si la visita trae la sesión del
                              admin, ese navegador queda en `internal_visitors` y las
                              visitas a Home de /admin lo descuentan AL LEER (regla 4):
                              salen también las que hizo antes de marcarse y las que
                              haga ya sin sesión. Las filas viejas sin visitor_id no
                              se pueden atribuir y siguen contando
      utils/                 Validaciones, manejo de errores async, zonas horarias,
                              Cloudinary (compartido por upload.js y playerBilling.js),
                              billingReminders.js (los dos libros de cobranza),
                              matchScope.js (de dónde sale la conferencia/grupo de
                              un partido: se deriva de sus equipos, no se captura.
                              Exporta el SQL que comparten las tres consultas
                              públicas y el árbol del panel),
                              matchPhase.js (de dónde sale la FASE de un partido:
                              phase_id, o derivada de week_label),
                              matchContext.js (lo que rodea a un partido, a su
                              fecha: ver "La página de un partido"),
                              standings.js (catálogo de desempates + motor de
                              ordenamiento; función pura, se prueba sin Postgres),
                              branchStandings.js (arma las tablas de una rama y
                              resuelve sus campeones),
                              rosterVisibility.js (qué sale de un roster en
                              público y quién lo decidió: los dos interruptores
                              de la categoría y el veto del equipo sobre la
                              foto. Puro, sin `db`, y con su versión de SQL
                              para las consultas que lo aplican sobre muchas
                              filas — ver "Roster público y pase de lista"),
                              attendance.js (el pase de lista: los dos estados,
                              quién aparece en la lista de un partido y cómo se
                              cuenta el acumulado. También puro; su consulta es
                              la MISMA para el público y para el pase de lista,
                              y lo único que cambia son las columnas que salen),
                              scoring.js (los PUNTOS de una predicción y cuándo
                              terminó un partido, `gradable_at`: fragmentos SQL),
                              rankingPredicciones.js (el ORDEN del ranking, el
                              lugar compartido en un empate y el ranking
                              repetido jornada por jornada. Puro),
                              bandeja.js (las reglas puras de "Mis
                              notificaciones": quién lee qué, y los avisos de lo
                              que sigues y de tus predicciones),
                              sesiones.js (cuándo deja de servir un token
                              después de cambiar la contraseña. Puro),
                              orgVisibility.js (qué organizaciones se publican
                              con `is_public`, cuándo una no existe para el
                              público y qué le pide a un medio transmitir. Puro,
                              con su versión de SQL — ver "Organizaciones:
                              publicar y verificar"),
                              leagueInvites.js (a qué equipo puede invitar una
                              liga, quién contesta por él, y cuándo un equipo
                              sale en el home. Puro, también con su versión de
                              SQL — ver "Un equipo vive en varias ligas"),
                              lugarDelPartido.js (a qué categoría, rama, sede,
                              grupo, conferencia y fase puede ir un partido:
                              solo a las de su liga),
                              email.js (los dos correos con código, por Resend;
                              EMAIL_TRANSPORT=log para el backend de pruebas)
      seed.js                Datos de ejemplo para desarrollo local
    scripts/                 Scripts de diagnóstico y limpieza de un solo uso.
                              Los de SOLO LECTURA usan `pg` directo y sin
                              migraciones, seguros contra producción:
                              diagnose-failed-leagues.mjs,
                              find-orphan-roster-players.mjs y
                              report-legacy-club-padron.mjs. Los que ESCRIBEN
                              simulan por defecto y solo actúan con --confirm:
                              delete-orphan-roster-players.mjs (jugadores dados
                              de alta sin rama) y cleanup-legacy-club-padron.mjs
                              (tira las tablas viejas del padrón del club).
                              backfill-team-conferences.mjs le pone a cada equipo
                              la conferencia que ya tenía repetida en sus partidos;
                              simula por defecto y escribe con --apply, solo en
                              branch_teams (nunca en matches ni predictions).
                              verify-standings.mjs revisa la tabla de posiciones
                              (estructura + la tabla ya calculada de una rama);
                              es de SOLO LECTURA, no escribe ni una fila.
    tests/
      unit/                  Pruebas puras, corren en el CI sin base de datos:
                              validation, timezones, standings, orgRoles,
                              prodGuard, rosterVisibility, attendance y
                              sesiones, entre otras. Varias cuidan algo que se
                              rompe en silencio: el reglamento de desempates,
                              quién puede qué, si la cara de un menor sale en
                              una página abierta, que "sin pasar lista" no se
                              convierta en "faltó", y que cambiar la contraseña
                              de verdad saque a quien tenía la sesión abierta.
      (resto)                Los once recorridos de punta a punta (NO corren en
                              el CI: necesitan un backend vivo apuntado a una rama
                              de Neon). Ver backend/tests/README.md
      server.js              Arranque de Express: CORS, rate limiting, rutas, manejo de errores
  frontend/
    index.html               <head> con Google Identity Services (login con Google) —
                              ya no tiene el script de Travelpayouts Drive, ver "Monetización"
    src/
      styles.css                 En qué orden se cargan los estilos de la app; no tiene reglas
      styles/                    Los estilos, por tema (ver "Los estilos, por partes")
      pages/
        Home, LeaguePage, CalendarPage, MatchPage, Login, Register,
        RegisterLeague, RegisterOrganizationPage, RegisterTeamPage, Dashboard,
        Notifications, AdminPanel, InviteClaim
        TeamPanel.jsx            Panel de trabajo del equipo: una página, seis
                                 secciones (ver "Cuotas del club")
        LeagueStructurePanel.jsx El panel de una liga: pide el árbol una vez y
                                 monta la sección de `?seccion=` (ver "El panel
                                 de una liga")
        StorePanel.jsx           El panel de una tienda: pide la tienda y su
                                 inventario una vez y monta la sección de
                                 `?seccion=` (ver "El panel de una tienda")
        MediaPanel.jsx           El panel de un medio: pide el medio, sus
                                 transmisiones y lo que se juega, y monta la
                                 sección de `?seccion=` (ver "El panel de un medio")
        PlayerStatementPage.jsx  /cuenta/:token — estado de cuenta del jugador,
                                 público y sin sesión
        PublicRosterPage.jsx     /partidos/:matchId/equipos/:teamId/roster — el
                                 roster recortado, público y sin sesión, y
                                 encima de la MISMA lista el pase de lista para
                                 quien tenga el permiso `asistencia`. No son dos
                                 pantallas: lo que cambia es si se puede marcar
      components/
        admin/                   El Panel Admin: una sección por archivo, sus piezas
                                 y su CSS, que se carga con el panel (ver "Panel Admin")
        league/                  El panel de una liga, armado con esas piezas: una
                                 sección por archivo, sus ventanas y league.css
                                 (ver "El panel de una liga")
        store/                   El panel de una tienda, con las mismas piezas y la
                                 barra de la liga: una sección por archivo, sus
                                 ventanas y store.css (ver "El panel de una tienda")
        media/                   El panel de un medio, igual que el de una tienda,
                                 con la fila de partido de la liga (ver "El panel
                                 de un medio")
        OrganizationProfileForm.jsx  El perfil de un medio, una tienda, una clínica
                                 o una marca. Lo comparten la página de una clínica
                                 o una marca y la ventana "Editar perfil" del panel
                                 de una tienda y del de un medio
        MatchHero.jsx            La portada de un partido: la cancha de noche, las
                                 end zones y los dos cascos (ver "La página de un
                                 partido"). Junto a ella, las secciones: MatchPoll,
                                 MatchCompare, MatchVenue, MatchWeek y MatchTeamCard
        LeagueHero.jsx           El encabezado de una liga: end zone, línea de gol y
                                 portada sin recortar (ver "La página de una liga")
        LeagueContacts.jsx       Sus botones de contacto, con el logo de cada red
        TeamStrip.jsx            Un equipo en su franja de cancha. La comparten la
                                 página de una liga y el filtro "Equipo" del calendario
        PreviewBanner.jsx        El aviso "Vista previa" de una liga sin publicar, en la
                                 página de la liga, de un torneo, de un roster y de un
                                 partido (ver "La vista previa de una liga sin publicar")
        FlightSearchWidget.jsx   Botón "Vuelo" de "Cómo llegar" — abre en una ventana
                                 el widget de búsqueda de Aviasales (ver "Monetización")
        StandingsTable.jsx       Una tabla de posiciones. Solo pinta: el orden y
                                 los desempates ya vienen resueltos del backend
        StandingsView.jsx        Campeones + pestañas por nivel + las tablas.
                                 La usan la página pública y la vista previa del panel
        CompetitionModelModal.jsx  La ventana "Competencia" de una rama:
                                 Fases · Formato · Títulos · Vista previa
                                 (ver "Tabla de posiciones y modelo de competencia")
        (resto de components/), context/, api/
      utils/
        leagueDisplay.js      Lo que la página de una liga dice de ella: contactos,
                              región, calendarios, orden de equipos y cuándo se apila.
                              Pura
        teamPaint.js          De qué color va la end zone de un equipo y cómo se
                              pone su logo: se lee del logo. Pura; el canvas vive
                              en useTeamPaint.js
        matchCompare.js       Los renglones de "Cara a cara" y la línea debajo
                              de cada casco. Pura: no calcula ningún récord
        matchShareCard.js     "Generar imagen" de un partido: su portada, dibujada
                              en canvas (ver "La imagen para compartir")
        shareCardField.js     La cancha de noche: la acostada de la imagen de un
                              partido, la de pie de la tabla, del ranking, del
                              bracket y del calendario, y lo que comparten: end
                              zones, cascos, letra y la tabla sobre la cancha
        weekShareCard.js      "Generar imagen" de una jornada completa, y
        seasonShareCard.js    la de la temporada de un equipo. Qué dicen sale de
        calendarImageFormat.js  aquí, pura (ver "Las imágenes del calendario")
        offlineQueue.js       La REGLA de la cola sin señal: qué se fusiona,
                              cuándo se reintenta, qué se enseña. Pura — la
                              cubre el CI (ver "Capturar sin señal")
        offlineDb.js          IndexedDB: el partido preparado y la cola
        offlineOutbox.js      La cola viva: persiste, reintenta sola y sube al
                              volver la señal, esté abierta o no la pantalla
        serviceWorker.js      Registro al arrancar + la descarga explícita que
                              dispara "Preparar partido"
        matchServices.js      Hotel (buildHotelSearchUrl) y Vuelos (iataForCity,
                               IATA_BY_CITY) — accesos comerciales por partido
        matchScope.js         Lado del navegador de la herencia de conferencia:
                               la etiqueta del partido (matchScopeLabel, la misma
                               en panel/calendario/página de partido), el filtro
                               por conferencia y el aviso de "a este equipo le
                               falta asignarla". No decide nada — el backend
                               resuelve por su cuenta
```

## Cómo correrlo en local

### 1. Backend

```powershell
cd backend
npm install
```

Copia `backend/.env.example` a `backend/.env` y rellena los valores reales (pide los que no tengas a quien administre las cuentas de Neon/Cloudinary/VAPID):

```powershell
Copy-Item .env.example .env
```

El `.env.example` trae comentarios explicando cada variable, incluyendo cómo generar `JWT_SECRET`.

La cadena termina en `?sslmode=verify-full`, y eso **no** es cosmético: `pg`
parsea `DATABASE_URL` y con lo que saca de ahí **pisa** el objeto `ssl` que
`config/db.js` le pasa a mano (`Object.assign` en `connection-parameters.js`),
así que el nivel real de verificación TLS lo decide la URL, no el código. Ese
objeto solo manda cuando la cadena viene **sin** `sslmode`, y por eso dice
`rejectUnauthorized: true`: es el único caso en que evita conectar sin validar.

```powershell
npm run seed     # opcional: crea datos de ejemplo (ligas, categorías, partidos)
npm run dev      # http://localhost:4000
```

#### Tu `DATABASE_URL` en local apunta a una rama, no a producción

Desde el 2026-09-19 el local trabaja contra la rama de Neon
**`desarrollo-local`**, no contra la base real. Es lo que exige la regla 1 de
`CLAUDE.md`, y desde esa fecha hay un candado que lo hace cumplir: si
`DATABASE_URL` apunta al host de `PROD_DATABASE_HOST`, **`npm run dev` se niega
a arrancar** (ver "Seguridad" para lo que el candado no cubre).

Una rama de Neon es una copia instantánea y copy-on-write: trae los datos
reales del momento en que se creó, pero lo que escribas ahí **no sube a
producción** y lo que pase en producción después **no baja a la rama**. Cuando
quieras datos frescos, se borra y se crea otra — son segundos y no cuesta nada.

```powershell
# Recrearla (el CLI no está instalado; se usa por npx)
npx -y neonctl@latest branches delete desarrollo-local `
  --project-id empty-feather-77325991 --org-id org-twilight-lab-25712139

npx -y neonctl@latest branches create --name desarrollo-local `
  --project-id empty-feather-77325991 --org-id org-twilight-lab-25712139
```

Del JSON que devuelve, la cadena que va en `DATABASE_URL` se arma con el
**`pooler_host`** (no el `host` pelón: así el local se comporta como producción,
que también va por el pooler en modo transacción) y terminada en
`?sslmode=verify-full`:

```
postgresql://<role>:<password>@<pooler_host>/<database>?sslmode=verify-full
```

`--org-id` no es opcional aunque solo haya una organización: sin él el CLI abre
un prompt interactivo que cuelga en una terminal no interactiva.

**Para ver producción de verdad** —leer, no escribir— está la salida de
emergencia del candado, que caduca sola el mismo día:

```powershell
$env:ALLOW_PROD_DB="2026-09-19"; npm run dev
```

> **Por qué existe todo lo de arriba.** Los dos sustos que lo provocaron, de
> vuelta en la época en que la `DATABASE_URL` local apuntaba a la base real:
>
> 1. **Levantar un segundo backend interrumpe el servicio.** Si ya hay uno
>    corriendo en el 4000 y arrancas otro, el segundo falla por `EADDRINUSE`
>    — pero antes de morir alcanza a correr `initSchema()` contra la base, y
>    eso tumba las consultas del que sí está sirviendo. Se ve como una tanda
>    de **500 en todos los endpoints** durante unos segundos, sin ninguna
>    causa aparente. Se cura solo al recargar; el error no es de la app.
> 2. **Todo lo que se probaba en local escribía en producción.** Registrar una
>    liga, invitar administradores o dar de alta jugadores desde
>    `localhost:5173` creaba filas reales, y la única defensa era acordarse. Por
>    eso ahora la defensa es el candado y la rama, no la memoria.

### 2. Frontend

En otra terminal:

```powershell
cd frontend
npm install
npm run dev      # http://localhost:5173
```

### 3. Pruebas de cobranza (opcional)

Dos recorridos de punta a punta en `backend/tests/`. **Nunca contra producción**
— se corren apuntando a una rama de Neon. Instrucciones en
`backend/tests/README.md`.

## Flujo de la app

**Público (sin cuenta):**

1. Inicio → grid de logos de ligas.
2. Click en liga → página de la liga: el encabezado con su portada y sus contactos, los calendarios y los equipos, todo dentro de un mismo panel (ver "La página de una liga").
3. Click en categoría → calendario de partidos. Cada tarjeta de partido es un solo link hacia `/partidos/:id` (`MatchPage.jsx`, ver "La página de un partido").

   El calendario se parte en **tramos por jornada**, cada uno con un encabezado (jornada, fechas y cuántos partidos) que se queda pegado bajo la barra de arriba mientras se desliza (`groupByJornada` en `utils/matchDisplay.js`). Tres decisiones:
   - **No se reordena.** Los tramos son partidos *consecutivos* de la misma jornada, en orden de fecha, que es como la afición busca qué sigue. Un partido reprogramado que cae entre otras jornadas forma su propio tramo con su etiqueta: la misma jornada puede salir dos veces, y es cierto. Reagruparlo lo pondría arriba de partidos que se juegan antes que él.
   - **Los empates de hora se acomodan.** El backend ordena solo por `match_date`, así que dos partidos a la misma hora exacta salen como caigan. Dentro del empate va primero el de la jornada anterior y al final el de la siguiente; si no, la Jornada 2 de ONEFA salía partida por un scrimmage a la misma hora.
   - **Solo donde aporta.** Con una sola jornada en pantalla (la vista "Jornada", o un calendario sin jornadas capturadas, que son la mayoría de las categorías chicas) no hay encabezado: no diría nada nuevo. La vista "Equipo" tampoco lo lleva, porque ahí hay un partido por jornada y cada tarjeta ya dice la suya.

   Para que el encabezado se pegue, `TopBar.jsx` publica su alto real en `--topbar-h` (cambia entre escritorio y celular), y `.league-header-panel` usa `overflow: clip` en vez de `hidden`: `hidden` lo volvía contenedor de scroll y el encabezado se iba con la página.

**Cualquier usuario con cuenta:**

1. Crea su cuenta en `/crear-cuenta`, o desde un botón de "Registrar…" del home. Cada sección del home (Ligas, Equipos, Medios de comunicación, Tiendas y proveedores) lleva el suyo, **visible con sesión y sin ella**, y siempre apunta a la pantalla de registro de ese tipo: `/registrar-liga`, `/registrar-equipo`, `/registrar-organizacion?tipo=media` o `?tipo=store`. Con sesión, abre el formulario y ya. Sin sesión, lo manda a **Crear cuenta** con un aviso de para qué se la pide, y en cuanto la tiene —con correo, con Google o después del código de verificación— sigue directo al formulario que quería. Si ya tenía cuenta, "Inicia sesión" conserva ese destino.
   - **Crear cuenta y no el login**, porque quien toca "Registrar…" sin sesión casi siempre es alguien nuevo. Las demás rutas protegidas siguen mandando al login, como siempre.
   - **Lo decide la ruta, no el home** (`ProtectedRoute` con `signupReason`, en `App.jsx`). Así cualquier enlace a esas tres pantallas se comporta igual —un link compartido, el "registra la liga" de `/registrar-equipo`—, y el home no tiene que saber si hay sesión.
   - **El destino viaja en el historial** (`location.state.from`), no en la URL: nadie puede armar un link que, después de entrar, te mande a otro lado.
   - `?tipo=` solo acepta un tipo que `GET /organizations/types` ofrezca y se salta la pregunta de "¿qué tipo de organización?"; cualquier otro valor cae en esa pregunta, como si no viniera nada.
2. Sin organización todavía, `/panel` ("Mi panel") enseña su cartelera y, al final, un recuadro con "Registrar liga", "Registrar equipo" y "Registrar organización" (ver "Mi panel").
3. Una liga registrada (`/registrar-liga`) queda como **pendiente de aprobación** — no aparece en el inicio hasta que un admin la apruebe desde `/admin`.
4. De ahí en adelante, cada liga, equipo u organización que administra (propio o entregado por invitación) aparece como una ficha en "Mi panel", con su nombre y con qué rol entra. Un clic abre su panel de trabajo.
5. Dentro del panel de una liga: agrega categorías, grupos, equipos, sedes y partidos; define fecha, sede, jornada, link de transmisión, estado (programado/en vivo/finalizado) y marcador — todo esto funciona con normalidad aunque la liga siga pendiente de aprobación. También puede importar partidos en bloque desde un Excel (`manage/matchImport.js`).
6. Puede generar una invitación (`invites.js`) para entregar un equipo específico a otra persona, que lo administra desde su propia cuenta — ese equipo aparece como su propio logo en el panel personal de quien lo recibe, no en el de quien registró la liga original.
7. También puede invitar a alguien más a administrar esa misma liga o equipo con el mismo acceso (botón "+ Invitar administrador" en el panel), sin quitarle el acceso a nadie — a diferencia del punto anterior, aquí no hay reemplazo, puede haber varios administradores a la vez.

**Admin (rol `admin`):**

- Acceso a `/admin` con endpoints propios en `admin.js` (fuera del alcance de un representante normal).
- Pestaña "Ligas": aprueba ligas pendientes (aparecen primero en la lista, marcadas), o las elimina.

## Partidos con fecha por definir

Hay partidos —y calendarios enteros— que se publican antes de tener fecha: se
sabe quién juega contra quién y en qué jornada, pero el día todavía no. Hasta
el 2026-11-01 el formulario no dejaba guardar sin "Fecha y hora", y el Excel
saltaba la fila con un error de Postgres, porque `matches.match_date` era
`NOT NULL`. Decidido con Alfredo ese día:

- **Sin fecha es `match_date` en `NULL`, y nada más.** No hay columna
  `date_tbd` ni fecha de relleno: un 1 de enero inventado para "ordenar" sería
  un dato falso que alguien acabaría leyendo como cierto. La migración solo le
  quita el `NOT NULL` (`ALTER … DROP NOT NULL`, en `config/schema/09-events-and-profiles.js`); ninguna
  fila existente cambia. La zona horaria se sigue guardando, para cuando
  llegue la fecha.
- **Es "fecha por definir", no "hora por definir".** Un partido con día y sin
  hora sigue capturándose con una hora; se decidió no abrir esa segunda
  variante. Lo que hay hoy a las 00:00 son importaciones de Excel sin hora.
- **En el formulario** es una casilla "Fecha por definir" junto a "Fecha y
  hora". La API la recibe como `match_date_local: null` explícito. Una cadena
  vacía sigue siendo error, y al crear también la llave que falta, para que un
  input que se quedó vacío por descuido no publique un partido sin fecha. Al
  editar, `null` borra la fecha, una fecha nueva la pone y la llave ausente no
  la toca; el visor también puede, porque la fecha ya era de lo que él cambia.
- **En el Excel**, una celda de Fecha vacía o que diga "por definir" (también
  "pendiente", "TBD", "por confirmar") importa el partido sin fecha. Una fecha
  que no se entiende también lo importa, con un aviso en esa fila que dice qué
  texto no se entendió: perder la fila es peor que un partido sin fecha que el
  aviso señala. Una hora sin fecha se descarta, también con aviso.
- **Dónde aparece: al final de su jornada.** Un partido de la Jornada 5 sin
  fecha va justo después del último de la Jornada 5 que sí tiene fecha. Si su
  jornada no tiene ninguno con fecha —o no tiene jornada—, va al final, en
  orden de jornada y luego de captura; así un calendario todo sin fechas sale
  en orden de jornada. Lo hacen `ordenarCalendario()` (`utils/matchDisplay.js`)
  para el calendario y el panel, y la misma regla en SQL para las flechas de
  partido anterior y siguiente (`GET /leagues/matches/:id`), que prometen el
  orden del calendario. Con todas las fechas capturadas el orden queda
  idéntico al de antes.
- **Nunca es "Próximo" ni pasa solo a "En vivo".** El estado automático y el
  aviso de "empieza en una hora" necesitan una hora; sin ella el partido se
  queda programado hasta que le pongan fecha o lo marquen a mano.
- **Predicciones: se puede votar.** La votación cierra cuando arranca el
  partido; sin fecha sigue abierta. Para que un partido que se jugó sin que
  nadie le pusiera fecha no quede abierto para siempre, el voto también se
  rechaza en cuanto el partido está En vivo o Finalizado — que es lo que ya
  hacía la pantalla, que solo ofrece votar en uno programado. En el ranking,
  un partido sin fecha **no cuenta como jugado** hasta que se califica: no
  detiene el cierre de su jornada, igual que un partido reprogramado a una
  fecha futura. El recordatorio de "te falta votar" se ancla en los partidos
  con fecha de la jornada y cuenta solo esos; una jornada toda sin fecha no
  manda recordatorio, porque no hay a qué hora anclarlo.
- **Avisos a quien lo sigue.** Ponerle fecha a un partido que no tenía, o
  quitársela a uno que todavía no se juega, es un cambio de programación como
  cualquier otro: deja su evento en "Mis notificaciones" ("Ahora la fecha está
  por definir").
- **El pase de lista** de un partido sin fecha usa el roster vigente: con la
  fecha en `NULL`, la comparación contra la baja de cada jugador deja dentro a
  los que siguen activos, que es lo correcto para un partido que todavía no
  se juega.

## Un partido y sus equipos

Un partido guarda a sus equipos dos veces: el **nombre** en texto
(`home_team`/`away_team`), que es lo que se lee en el calendario, y el **id**
(`home_team_id`/`away_team_id`), que es lo que cuenta. Sin sus dos ids, un
partido publicado no entra en la tabla de posiciones (`computeStandings()` los
pide inscritos en la rama), no hereda conferencia ni grupo
(`utils/matchScope.js`), sale sin logos en el calendario del torneo, y no tiene
roster, pase de lista ni estadísticas. Se ve, pero no cuenta en nada.

**El organizador solo escribe el nombre; enlazarlo es trabajo de la app.**
Hasta el 2026-12-02 dos de los caminos no enlazaban —el Excel del torneo con
"Publicar todos" (PD-34), y crear el equipo en la liga o inscribirlo en una rama
(PD-50)—, y no se notó hasta que entró ONEFA 2025: Borregos Tec Querétaro no
existía, sus 10 partidos se cargaron con su nombre, y crearlo después en la liga
no los enlazó. Se enlazaron a mano, con un script de una sola vez.

### Qué equipo es un nombre

Lo decide una sola consulta, `equipoElegibleSql()` en `utils/enlaceDeEquipos.js`:
el equipo **elegible** en esa categoría que se llama así, sin distinguir
mayúsculas, en este orden:

1. Miembro de la liga de la categoría (`league_teams`), elegible en cualquiera
   de sus torneos sin inscribirse aparte.
2. Invitado a ese torneo (`tournament_teams`), aunque sea de otra liga. Ya no se
   agregan; los que había se siguen leyendo ("Un equipo vive en varias ligas").
3. Inscrito en una rama de esa categoría (`branch_teams`): el que salió de la
   liga a media temporada y sigue jugando la rama donde estaba.

**Ninguno es `teams.league_id`**, que dice qué liga lo creó y no dónde juega.
Hasta el 2026-12-29 era el tercero, y el único de una categoría sin torneo: ahí
un equipo que llegó por invitación no existía, y en todas las demás seguía
contando uno que la liga ya había sacado, solo porque ella lo creó.

Con dos del mismo nombre en el mismo nivel gana el de id menor, para que la
misma pregunta dé siempre la misma respuesta. Es el orden que ya tenía
`resolveTeamId()` al crear y editar un partido; lo nuevo es que ahora es el de
todos. Había cuatro búsquedas distintas: esa, la de los dos Excel
(`teams.league_id` a secas, así que un invitado de otra liga entraba en texto),
la del Excel del torneo, que encontraba al equipo y no guardaba su id, y la de
las reconciliaciones al agregar un equipo, por nombre y sin preguntar si el
equipo era elegible ahí.

**Se midió antes de cambiarla**, en solo lectura y con los datos de
`desarrollo-local`: de los 538 lados de partido que ya tenían id, la consulta
nueva da el mismo equipo en los 538; de los 458 pares de categoría y nombre de
sus partidos, el Excel encuentra el mismo equipo que antes en los 458; y en
ninguna categoría hay dos equipos elegibles con el mismo nombre. Se volvió a
medir el 2026-12-29, al cambiar el tercer camino: de 832 pares, 825 dan el mismo
equipo, y los 7 que cambian son de ligas que crean las propias suites.

### Cuándo se enlaza

| Momento | Qué se enlaza |
|-|-|
| Crear un partido a mano | sus dos equipos |
| Editarlo, también al darle "Publicar" | el que falte y el que cambió de nombre. El que ya estaba se queda (abajo) |
| El Excel de una categoría y el del torneo | cada fila, al importarla |
| "Publicar todos" | los que falten, en la misma sentencia que publica y deja su evento `published` |
| Crear un equipo en la liga, o que uno que ya existe acepte su invitación | los partidos de la liga que lo nombran |
| Inscribirlo en una rama | los partidos de ese torneo que lo nombran (en una categoría sin torneo, los de esa categoría) |

Los tres de abajo **llenan lo que falta y nunca desenlazan**. Y no le ponen a
cada partido "este equipo": lo vuelven a resolver con la misma consulta, así
que un equipo que no es elegible en un torneo no se enlaza ahí aunque se llame
igual.

Un nombre que no coincide con nadie entra en texto, con su aviso en el
resultado del Excel ("no coincide con ningún equipo registrado — se importó tal
cual escrito"), y se enlaza solo el día que ese equipo se da de alta o acepta la
invitación de la liga. Lo recorre de punta a punta
`tests/enlace-de-equipos.e2e.mjs`.

### Editar un partido no le quita su equipo

Un partido se vuelve a abrir muchas veces después de jugarse: para capturar el
marcador, para corregirlo, para pegar el link de la repetición. Hasta el
2026-12-29 cada edición buscaba otra vez a los dos equipos por el nombre que el
partido trae escrito, y el que ya no salía en esa búsqueda se quedaba en `NULL`:
**capturar un marcador sacaba el juego de la tabla de posiciones**, sin que nadie
hubiera tocado a los equipos. Pasaba por dos caminos, y con un equipo en varias
ligas los dos dejan de ser raros:

- **El equipo salió de la liga.** "Sacar de la liga" promete que sus partidos se
  quedan.
- **El equipo se cambió el nombre.** Ya entregado, eso lo hace solo él. El partido
  sigue diciendo el de antes, a propósito: así se llamaba cuando lo jugó.

La regla está en `idAlEditar()`: **si nadie le cambió el nombre al partido, se
queda con el equipo que tenía**, aunque hoy otro se llame como él antes. Hay una
sola excepción: que el que tenía ya no juegue ahí y otro de la liga se llame
igual. Es la liga que sacó a un equipo repetido y quiere que cuente el bueno.
Cambiarle el nombre vuelve a buscar, como siempre, y uno que no existe lo
desenlaza.

**La ventana de editar tenía la otra mitad del problema** (`utils/matchTeams.js`).
El equipo es obligatorio y se elige de la lista de la liga, así que con uno que
ya no está en ella el navegador no dejaba guardar ni el marcador: la única salida
era ponerle al partido un equipo que no jugó. Ahora el que trae el partido sigue
en la lista, con la razón debajo ("Hoy se llama…", "Ya no está en tu liga"), y se
puede guardar sin cambiarlo. Solo se avisa del nombre que no está conectado con
ningún equipo, que es el que no cuenta en la tabla; ese también se puede dejar, y
si el equipo ya está invitado se conecta cuando acepte.

### Un partido no sale de su liga

Además de sus equipos, un partido dice dónde va: su categoría, su rama, su sede, y
el grupo, la conferencia y la fase que traiga puestos a mano. **Todo eso es de la
misma liga que el partido, y la rama, de su categoría.** Lo comprueba
`lugarDelPartido()` (`utils/lugarDelPartido.js`) en las dos rutas que lo reciben,
crear y editar; los dos Excel ya lo hacían, porque buscan cada cosa por su nombre
dentro de la liga.

Hasta el 2026-12-29 nadie lo comprobaba (PD-56). La guarda de esas rutas mira la
categoría o el partido de la URL, que sí es de quien pregunta, y no lo que viene en
la petición. Desde las pantallas no se podía, porque solo ofrecen lo de la propia
liga; mandando la petición a mano, una liga publicaba un partido en el calendario
de otra, y desde ese momento solo la otra lo podía borrar.

Tres decisiones de esa función:

- **Se pregunta de qué liga es, no si quien edita tiene permiso allá.** Quien lleva
  dos ligas tampoco pasa un partido de una a la otra: sus equipos, sus rosters y su
  tabla se quedarían en la primera.
- **Solo se revisa lo que cambia.** Si un partido ya traía algo que no es de su
  liga, capturar el marcador no se frena por eso.
- **Lo ajeno y lo que no existe se contestan igual** ("no es de esta liga o ya no
  existe", 400), para no decir qué hay en una liga ajena. Un id que ya se borró
  contestaba 500.

Lo recorre la sección 14 de `tests/enlace-de-equipos.e2e.mjs`. Lo que sigue
abierto es más chico y dentro de una misma liga: un partido que se cambia de rama se
lleva la fase de la anterior (PD-59).

### Lo que no se hizo, a propósito

- **El botón "Conectar equipos con sus partidos" no regresa.** Se fue el
  2026-09-03 con `LeagueRoster.jsx`, y su ruta,
  `PATCH /leagues/:leagueId/roster/sync-matches`, siguió viva sin que nada la
  llamara; se quitó junto con `api.syncRosterMatches`. Con el enlace en todos
  los momentos de arriba, el único caso que queda es un nombre escrito distinto
  ("BORREGOS QRO" contra "BORREGOS TEC QRO"), y ese el botón tampoco lo
  resolvía: buscaba por el mismo nombre. Se arregla editando el partido y
  eligiendo al equipo de la lista, y el formulario avisa cuando el nombre "no
  está entre los equipos de tu liga". Las tres pantallas que
  mandaban a buscar el botón —estadísticas, pase de lista y captura por
  jugada— ahora dicen eso.
- **Ni script ni respaldo nuevo para los partidos ya publicados sin ids.** En
  las cuatro ligas públicas no hay ninguno: 0 de 427, leído con la API pública
  el 2026-12-02. Uno que venga de antes de este cambio se enlaza al editarlo, y
  el calendario de una categoría y la página de un partido conservan su
  respaldo por nombre para los logos (ver "Jubilar `teams.league_id`").
- **Renombrar un equipo no enlaza.** Si a un equipo se le corrige el nombre
  para que coincida con el de unos partidos en texto, esos partidos siguen en
  texto hasta que se editan. No se ha visto el caso; si aparece, es una
  llamada más a `enlazarPartidosDelEquipo()` en `PUT /manage/teams/:id`. Los
  que ya lo tenían enlazado no lo pierden.

## El home

`/` (`Home.jsx`) es la primera impresión de CFBAMX, y eran 58 cuadritos verdes iguales
sobre el pasto, con el lema hasta el final de la página y un botón de "Ir al inicio". Se
rehízo el 2026-11-07 con una condición de Alfredo: que los equipos **no** se acomoden como
dentro de una liga. Ahí cada uno es un renglón de una lista, y eso le quita su
individualidad.

### El muro de cascos

Todos los equipos lado a lado, sin separarlos por liga, cada uno en su nicho
(`TeamNiche.jsx`): su casco en grande, encendido con su color, y su nombre en una placa
debajo de la línea de gol. La idea viene del muro de cascos del College Football Hall of
Fame. El verde noche de la página no compite: el único color de la pantalla es el de los
equipos y las ligas.

- **Todos miden lo mismo.** CFBAMX es un medio y nadie recibe un trato que los demás no
  tengan. De un nicho a otro solo cambia lo que ya era de cada equipo.
- **Van por abecedario.** El orden de antes era el de captura, que juntaba a los de ONEFA
  en las primeras filas y se leía como una lista de ligas. Por abecedario se revuelven, y
  cualquiera encuentra al suyo.
- **No dicen de qué liga son.** A propósito: aquí el protagonista es el equipo.
- **El casco y el color, y nada más.** Es lo único que tienen los 58. La portada no entra:
  la subieron 25, casi todas son flyers con texto hasta las orillas que repiten el mismo
  casco, y recortarlas es lo que "La portada no se recorta" prohíbe. Se queda en la ficha.

**Un casco del color de su equipo.** `TeamStrip` pone el casco sobre el pasto porque un
casco rojo sobre rojo desaparece. Aquí el nicho sí es del color del equipo, así que la luz
va detrás del casco, las orillas se quedan en sombra y un filo claro de 1 px lo despega del
fondo. Se compararon seis variantes con los casos peores (guinda sobre guinda, dorado sobre
dorado, negro sobre rojo, logos cuadrados): la calcomanía con borde blanco separaba más,
pero se veía a pegatina.

El color es el de todas las pantallas (`useTeamPaint`): sale del logo, y `teams.brand_color`
manda si el equipo eligió uno. Para eso `GET /leagues/all-teams` lo manda desde el
2026-11-07.

### Las ligas

La misma anatomía de un nicho, de lado: el logo y el nombre sobre su color, y la región en
la placa. La región va en la placa por una medida: es letra chica, y sobre un logo de tono
medio no se lee ni en blanco ni en negro. Recorriendo 912 colores con las capas del CSS,
sobre el color reprobaba en 171. El nombre sí pasa sobre cualquiera por su tamaño: el peor
da 3.15:1, y el mínimo a esa medida es 3:1.

En un teléfono van de dos en dos: apiladas se comían la primera pantalla.

### El lema, arriba y en chico

En julio (`1f7ccbb`) el lema se bajó para que las ligas salieran primero, y con los equipos
se fue hasta el final de la página, donde casi nadie lo veía. Regresó arriba sin cambiar esa
decisión: ya no es un hero de 400 px sino dos renglones dentro del panel, y las ligas siguen
en la primera pantalla, a menos de 320 px en una computadora y en un teléfono. "Temporada en
curso" e "Ir al inicio" se fueron: no decían nada.

### Lo que sobra del muro

Los equipos casi nunca llenan la última fila. Los lugares que quedan son nichos apagados y
un solo enlace, "¿Falta tu equipo?", que cierra el muro en un rectángulo y le habla a quien
lo recorrió y no se encontró. El "Registrar equipo" de arriba es para quien ya viene a eso.

Las columnas del muro son fijas (de 3 a 8, con container queries y no con `auto-fill`) para
que `.hm-libre` sepa cuántos lugares ocupar: el resto lo saca `mod()` con el total de equipos
(`--n`), sin JavaScript. Un navegador sin `mod()` lo deja en un solo lugar, y no se rompe
nada. Con una fila exacta, ocupa un renglón entero.

Los "Registrar…" pasaron de amarillo a contorno: siguen a la vista con sesión y sin ella,
pero quien llega viene a ver, no a registrarse.

### Mientras carga

La API tarda hasta 40 s en despertar (PD-03), así que para quien llega en frío la pantalla
de carga *es* la primera impresión. Antes eran cuatro letreros de "Cargando…" apilados.
Ahora el home enseña su forma, apagada, con un solo aviso, y cada nicho se enciende al leer
su logo. Es la única animación de la página, y `prefers-reduced-motion` la apaga.

### La ficha de un equipo

Se abría con el mismo degradado verde y dorado para todos, y después de un nicho guinda se
sentía de otra aplicación. Ahora lleva el color del equipo (`.ficha-de-equipo`), igual que
sus dos vistas previas del editor (`TeamForm`, `TeamProfileSection`), que dicen "así se ve tu
ficha": quien elige su color lo ve ahí mismo. La portada, si la hay, sigue ganando. Una sede
o un medio no tienen color de equipo y se quedan con su degradado.

### Lo que pesa

Son más imágenes y pesa menos: el home pasó de 65 imágenes y 6.1 MB a 127 y 1.2 MB. Antes
bajaba cada logo en su tamaño original para pintarlo a 64 px; ahora se le pide a Cloudinary a
la medida (`imagenAjustada`). Cada logo se baja dos veces a propósito: la versión de 96 px es
la que se lee para sacarle el color (ver "El color sale del logo").

### Fuera de esta versión

- **Un buscador de equipos.** Con 58, el abecedario alcanza.

`TeamCard` se fue el 2026-12-06 con PD-44: la página de un torneo, la última que lo usaba,
pasó a `TeamStrip`.

---

## La página de un partido

`/partidos/:id` es a donde llega cada link que circula por WhatsApp, y hasta el
2026-11-04 era una tarjeta de 520 px con una docena de botones amarillos, encima
de tres fichas sueltas sobre la cancha. Tenía todo y nada decía qué mirar
primero. Se rehízo para que se lea como la página de un evento, sin pedirle a
nadie que capture un dato nuevo: todo lo que enseña ya estaba en la base.

### Lo que la ordena

Tres preguntas de quien llega, y la respuesta a cada una en un solo lugar:

- **¿Quién llega mejor?** La columna principal: "¿Quién gana?", "Cara a cara",
  "Cómo llegan" y "Antes se enfrentaron".
- **¿Cómo lo veo?** Los botones de la portada, que dicen a dónde llevan ("Ver
  partido en YouTube"): los de la liga y los de cada equipo, sin pisarse (ver
  "Cómo verlo: los links de la liga y los de cada equipo"). Y "También
  transmiten".
- **¿Cómo llego?** "Cómo llegar": la sede, junto con Maps, Hotel y Vuelo, que
  antes eran botones sueltos en la tarjeta.

La portada cambia con el momento del partido: antes, la hora en grande con su
cuenta regresiva; en vivo y al terminar, el marcador. Al terminar, además, se
quitan Hotel, Vuelo y Boletos —el link de hotel se arma con la fecha del juego—,
el botón de ver dice "Ver repetición", "Cómo llegan" pasa a "Cómo llegaron" y
"¿Quién gana?" se vuelve "Así votó la afición". Mientras se puede votar, el
resultado se ve hasta después de votar, para que no empuje el voto de nadie; ya
cerrada la votación no hay voto que empujar.

**Cuándo se cierra la votación lo dice el candado del backend, no el estado del
partido** (`votacionAbierta`, `utils/matchStatus.js`, copia de
`MATCH_VOTING_CLOSED_SQL`): en cuanto pasa su hora, o cuando lo marcan En vivo o
Finalizado. Hasta el 2026-12-02 la pantalla preguntaba "¿está programado?", y en
una categoría sin estado automático un partido sigue programado después de su
hora hasta que alguien lo marca: la página y la tarjeta del calendario ofrecían
votar, y el premio decía "si aciertas", cuando el backend ya no aceptaba el voto.
La portada sí sigue el estado: ahí se queda la hora hasta que lo marquen.

Si una tienda le puso premio al partido, va justo debajo de "¿Quién gana?"
(`MatchPrizes.jsx`), y dice en qué momento va: "🎁 Premio para quien acierte"
mientras se vota; ya cerrada la votación, el mismo título con "La votación ya
cerró. A quien acierte le llega con su aviso del resultado"; y "para quien
acertó" cuando el partido terminó. El de en medio existe para no decir "quien
acertó lo recibió" de un partido que se está jugando. Sin premio no hay nada, ni
un lugar vacío (ver "Premios por acertar").

Hay **un solo botón amarillo**, el primero de la portada. Antes lo eran todos, y
un botón amarillo entre doce no dice nada. Los demás van de contorno, y los
emojis de los botones se cambiaron por iconos dibujados a mano
(`MatchIcons.jsx`): cada teléfono pinta un emoji distinto.

Debajo de la portada hay una sola placa, del verde de la cancha llevado casi a
negro, en vez de tarjetas sobre el pasto. Es la misma decisión de la vitrina de
una tienda, y aquí responde a la queja concreta: se leía como cosas juntas, no
como una pantalla. El fondo de cancha se conserva en la portada, donde ya no es
un fondo sino el tema.

### Cómo verlo: los links de la liga y los de cada equipo

Un partido tiene links de dos dueños, y cada uno los pone por su razón: **la
liga**, en "Editar partido" o en la columna del Excel, casi siempre el video
exacto de ese juego; y **cada equipo**, en su ficha, el canal donde transmite
cuando juega en casa o de visita. Desde el 2026-12-03 no comparten lugar: la
portada enseña los dos, y cambiar uno no toca el otro. Lo pidió Alfredo así: *"uno
lo puso el equipo por algo y el otro lo puso la liga por algo, así que en lugar de
pelear el espacio, simplemente que aparezcan ambos"*.

Hasta ese día el partido tenía una sola lista (`matches.stream_links`, y lo mismo
`ticket_links`) y los links del equipo se **copiaban** adentro: la ventana de
"Nuevo partido" los sugería, el Excel los sumaba, y al guardar su ficha
`syncTeamLinksToMatches()` reescribía la lista de cada partido suyo sin terminar
con los del equipo, exacta. Lo que la liga hubiera pegado ahí se borraba. Y "sin
terminar" era casi todo: medido el 2026-12-03 con la API pública, 138 partidos de
ONEFA ya jugados seguían como programados —nadie los marca como finalizados— y 93
traían un link que no es de ninguno de sus equipos, casi siempre el video del
juego. Cualquiera de esos equipos que guardara su ficha cambiaba ese video por su
canal.

Cómo queda:

- **`matches.stream_links` y `ticket_links` son de la liga.** Los escribe quien
  edita el partido —dueño, administrador o visor de la liga
  (`CAMPOS_DE_MARCADORES`)— y la columna del Excel, y nadie más. La ventana ya no
  sugiere los del equipo y el Excel ya no los suma: copiaban algo que el partido
  ya puede leer.
- **Los del equipo se leen de su ficha al abrir el partido (regla 4), no se
  copian.** El local pone sus links "en casa" y el visitante los "de visita".
  `GET /leagues/matches/:id` los manda dentro de `home_team_details` y
  `away_team_details` (`stream_links` y `ticket_links`), del mismo equipo que pinta
  la portada: por el id del partido, y por nombre entre los miembros de la liga si
  el partido no lo trae. Un equipo que cambia su link lo cambia en todos sus
  partidos al instante, como el logo; si lo borra, sale de todos. Guardar la ficha
  ya no escribe en ningún partido, de ninguna liga.
- **También en los partidos que ya se jugaron.** Antes, un partido finalizado se
  quedaba con lo que tenía al terminar; ahora enseña el link de hoy de sus
  equipos, que casi siempre es un canal (`…/streams`, `live.tec.mx/borregos-onefa`):
  ahí está la repetición. Por eso un partido viejo de un equipo con link gana "Ver
  repetición en…" aunque nadie lo haya pegado. La otra salida —congelar los del
  equipo al terminar— necesita saber cuándo terminó, y ese estado no es confiable:
  los 138 de arriba nunca se marcaron.
- **Lo que ya estaba guardado se queda como de la liga.** No hay migración: de la
  lista vieja no se puede saber qué pegó la liga y qué copió el equipo. Casi
  siempre la copia es igual al link de hoy del equipo, y sale una vez. Si el
  equipo lo cambia después, la copia vieja se queda en esos partidos —todos ya
  jugados al 2026-12-03— y la liga la quita en "Editar partido".
- **Ninguno esconde al otro.** La liga no puede quitar de su partido el link de
  un equipo, ni el equipo el de la liga.

**Los botones** (`botonesDeLinks` y `linksDelPartido`, `utils/matchDisplay.js`):
primero los de la liga, luego los del local y luego los del visitante, y el primero
es el amarillo. Un mismo link puesto por dos sale una vez. Un botón de ver dice "Ver
partido en YouTube", como siempre; si los botones son de dos dueños o más, cada uno
dice además de quién es —"Ver partido en YouTube · ONEFA", "Ver partido en YouTube
· LEONES UAMN"—, porque casi todo es YouTube y dos botones iguales no dicen cuál es
cuál. Si todos son de la liga, no: no hay nada que distinguir. Boletos sigue la
misma regla: "Comprar boletos" si es uno, con su plataforma si son varios y con su
dueño si son de varios. El texto que acompaña a la imagen para compartir lleva todos
los de ver, sin repetir y sin decir de quién es cada uno.

Un link que no empiece con `http://` o `https://` no se pinta. Nadie lo puede guardar
desde una ventana, pero los dos Excel solo pedían que `new URL()` lo entendiera, y
eso deja pasar `javascript:…` (desde el 2026-12-03 piden lo mismo que la ventana).
El botón abre en otra pestaña sin acceso a la página (`noopener`), y ahí Chrome no lo
corre como CFBAMX —probado ese día: en la misma pestaña sí corre y alcanza la
sesión—; el filtro está para que no dependa de eso.

Durante un despliegue no se rompe nada: con el frontend nuevo y el backend viejo,
los equipos todavía no mandan sus links y la lista de la liga trae la mezcla de
siempre; con el frontend viejo y el backend nuevo, por unos minutos solo se ven
los de la liga.

### La portada: dos cascos en medio campo

La cancha vista de una end zone a la otra, de noche. Cada end zone va pintada del
color de su equipo, con su nombre rotulado, y los dos cascos se encuentran en
medio campo con el marcador entre ellos. La idea no se inventó: casi todos los
logos de ONEFA son cascos, `away_logo_url` ya existía para que miraran hacia el
otro lado (ver el bracket), y la portada que Zorros subió trae su propia end zone
pintada. Es un encabezado que solo puede ser de futbol americano, y como cada
partido trae sus colores, ninguno se ve igual a otro.

El único movimiento de la página es la entrada de los cascos, y se vuelve a ver
al pasar a otro partido. Con `prefers-reduced-motion` no hay animación.

El nombre rotulado es decoración (`aria-hidden`): el legible va debajo del
casco. La letra se mide contra la altura de la end zone con `container-type:
size`, para que quepan igual "OSOS" y "AUTÉNTICOS TIGRES UANL".

### El color sale del logo

`teams.brand_color` manda, pero de 217 equipos solo uno lo capturó, y pedírselo a
los demás es exactamente la clase de trabajo que nadie hace. En cambio, todos
tienen logo y el color ya está ahí: `utils/teamPaint.js` lo lee en el navegador,
de una copia de 96 px, al abrir la página (regla 4). Si un equipo cambia de logo,
su cancha cambia sola.

- **Se descarta lo que no dice nada del equipo:** el blanco del casco, el negro
  de la careta y los grises del metal. Un logo puro blanco y negro no tiene color,
  y se queda con el verde de la cancha.
- **El peso es la saturación al cuadrado.** Contar pixeles dejaba a TECOS en rosa:
  en su casco blanco, el filo suavizado entre el rojo y el blanco ocupa casi
  tantos pixeles como el rojo.
- **El color se ajusta al de una cancha pintada.** El de un casco trae el brillo
  del metal: un dorado sale mostaza. Los amarillos se quedan claros porque
  oscurecidos se vuelven café, y el nombre se escribe en la tinta que más
  contraste tenga: un amarillo lleva letra oscura, como la end zone de Zorros. La
  prueba exige 4.5:1 con cualquier color.
- **Tres formas de poner un logo.** *Casco*: fondo transparente, directo sobre el
  pasto. *Placa*: casi todo lleno con las esquinas redondeadas vacías, como los de
  la LFA; va directo pero más chico, porque a tamaño de casco un cuadro lleno pesa
  el doble. *Disco*: con fondo propio, un JPG sobre negro o sobre blanco, recortado
  en círculo. Medido el 2026-11-04 en los 40 equipos de ONEFA y LFA: 29 cascos, 7
  placas y 4 discos. De visitante son 26, 7 y 7: Borregos Puebla, Potros Salvajes,
  Indios y Correcaminos son casco en casa, pero su logo de visitante es un JPG
  sobre negro. Se arregla solo el día que suban esa versión en PNG.

Es una imagen aparte de la que se ve, pedida con `crossOrigin`: un logo sin
permisos para leerlo simplemente no se lee, y se queda en verde y en disco. Si se
le pusiera a la imagen visible, ese logo no se vería.

### "Cómo llegan" se lee a la fecha del partido

`GET /leagues/matches/:id/context` dice con qué récord y en qué lugar llegó cada
equipo, sus últimos cinco resultados, sus enfrentamientos anteriores y qué más se
juega esa jornada. Nadie guarda nada de esto (regla 4).

- **A la fecha del partido, no a la de hoy.** La tabla responde cómo va la
  temporada; esta pantalla, cómo llegaron a ESTE juego. Con el récord de hoy, un
  partido de la Jornada 2 diría que los dos llegaron 8-1, y un resultado de la
  Jornada 9 aparecería entre sus "últimos resultados". `utils/matchContext.js`
  recorta los partidos por fecha y `tablesOf()` vuelve a calcular las tablas.
- **Es el mismo motor de la tabla.** No hay un segundo cálculo que pueda decir
  otra cosa: `tablesOf()` es el ciclo que ya usaba la tabla pública. Para un
  partido que no se ha jugado, el récord y el lugar son los de la tabla.
- **Los playoffs cuentan como resultado, no como récord.** No suman a la tabla,
  pero son lo último que jugó el equipo. Un scrimmage no cuenta para ninguno.
- **Los enfrentamientos anteriores cruzan temporadas y ligas**, y solo de ligas
  públicas: un cruce de hace dos años es justo lo que esa lista quiere contar. En la vista
  previa de una liga sin publicar, también los de esa misma liga.
- **Va en su propia llamada.** Calcular las tablas de una rama no es gratis, y el
  partido se pinta sin esperarlas. Si falla, o durante un despliegue en que Vercel
  ya terminó y Render todavía no, solo faltan esas secciones.
- **Una liga sin publicar responde 200 y vacío**, el mismo filtro que la tabla. El
  partido se sigue viendo por su link, como siempre. A quien la administra sí le responde,
  con `preview: true` (ver "La vista previa de una liga sin publicar").

"Cara a cara" marca quién va mejor solo donde la comparación es justa: en tablas
distintas no hay ventaja que marcar, porque ser 2.º de un grupo no es mejor ni
peor que ser 3.º de otro. Los resultados se dicen con una letra (G, P, E), no con
verde y rojo: decir que alguien perdió no necesita pintarlo de rojo (regla 10).

### Datos que faltan

La página se arma con lo que haya y no guarda lugar para lo demás. De 58 equipos,
1 tiene ciudad y 1 institución, y la LFA no tiene ninguna sede registrada, así que
una ficha que reservara esos renglones saldría vacía casi siempre:

- Sin sede registrada se usa `matches.venue`, el texto libre. Es lo único que
  tiene la LFA, y la final del Tazón México no decía dónde se jugó aunque el dato
  estuviera ahí.
- Sin portada, la ficha del equipo lleva las franjas de su end zone.
- Un partido terminado sin marcador dice "Marcador por capturar", no "VS".
- En vivo se enseña el marcador si ya lo capturaron, y el que va abajo no se
  apaga: eso es solo para el perdedor de un partido terminado.

### La imagen para compartir

**Generar imagen** es esta misma portada, en publicación (1080×1350), en historia
(1080×1920) y en horizontal (2160×960), dibujada en el navegador de quien la pide
con canvas 2D (`utils/matchShareCard.js`). Hasta el 2026-11-04 fue otra pieza, con
la cancha clara y los logos en círculo: lo que circulaba ya no se parecía a la
página a la que llevaba.

- **Las dos verticales llevan el acomodo del teléfono:** los cascos lado a lado y,
  debajo, la hora o el marcador. Una imagen vertical es esa misma pantalla; con la
  hora en medio, como en la computadora, los cascos saldrían a la mitad del tamaño.
- **La horizontal es la cancha completa.** 2160×960 es la proporción real de un
  campo, 120 yardas por 53⅓, y cada end zone mide sus 10 yardas. La portada en una
  computadora sale casi igual (a 1440 px de ventana mide 1425×567 o 1425×628, según
  lo que traiga el partido), así que aquí sí cabe su acomodo: un casco de cada lado
  y la hora o el marcador en medio, con cascos de 536 px contra los 388 de la
  publicación. La cancha llena toda la imagen, sin el pie oscuro de las verticales,
  y la fila de la liga va centrada arriba.
- **La horizontal no lleva el logo de CFBAMX.** Se probó en la esquina de arriba,
  donde la página tiene las flechas, y Alfredo lo quitó. Lo que queda de la marca es
  el balón amarillo de la fila de la liga.
- **La horizontal dice lo mismo que la publicación**, con el récord y el lugar
  debajo de cada nombre, o "Local" y "Visitante" si no hay. Se probó sin esa línea y
  Alfredo la regresó. "Cara a cara" sigue siendo solo de la historia.
- **La horizontal es solo de un partido.** `FORMATS`, en `shareCardCommon.js`, lo
  comparten todas las imágenes y cada una pinta un botón por formato: agregarla ahí
  le pondría "Horizontal" a la tabla, al bracket, al ranking y al jugador, que no la
  saben dibujar. Por eso se suma en `matchShareCard.js`.
- **Entre los cascos de la horizontal el espacio es justo:** el marcador, la fecha
  y "Marcador por capturar" bajan de letra hasta caber, porque a su tamaño completo
  un 88-48 ya rozaba las máscaras. En las verticales nunca hace falta.
- **No puede decir otra cosa que la portada.** Los textos salen de las mismas
  funciones (`centroDelPartido`, `detalleDelPartido`, `sedeDelPartido`,
  `lineaDelEquipo`, `filasCaraACara`), y el color y la forma de cada logo, de la
  pintura que la página ya leyó (`useTeamPaint`). Lo único repetido son los
  estilos de `.mh`, que en canvas se escriben a mano en `utils/shareCardField.js`:
  si cambian en `styles/match-page.css`, se cambian también ahí, y con ellos cambia la imagen
  de la tabla, que se dibuja sobre la misma cancha.
- **Arriba va el logo de la liga de un lado y, del otro, el balón amarillo de
  CFBAMX**, como en las demás imágenes. Aquí va solo, sin el recuadro verde del
  favicon, que sobre la cancha de noche sería un parche, y discreto: del alto del
  texto y un poco apagado, porque esa fila es de la liga.
- **La cuenta regresiva no va.** Una imagen no corre: "Faltan 2 días" sería falso
  al día siguiente de publicarla.
- **Los botones tampoco van.** Se probaron, porque dicen dónde se transmite, y
  Alfredo los quitó: se veían mal, y en una imagen un botón no se puede tocar. Los
  links de transmisión y el de la página del partido viajan en el texto que
  acompaña a la imagen.
- **La historia lleva además "Cara a cara"**, con todos sus renglones, en el orden
  de la página. La publicación es solo la portada: esos ocho o nueve renglones se
  los quitarían a los cascos. Si nadie ha jugado no hay tabla, y la portada ocupa
  toda la historia.
- **Una historia deja libres los primeros 96 px**, que es lo que tapa la barra de
  Instagram.
- **Lo que sobra se reparte entre los bloques**, y un partido sin sede no le
  aparta lugar. Siempre sobra: el caso más alto, con nueve renglones de "Cara a
  cara", un nombre partido en dos y un partido en vivo, sigue cabiendo.
- **Sale como esté la portada en ese momento.** Si alguien la genera antes de que
  llegue el contexto, dice "Local" y "Visitante", igual que la página mientras
  carga. Un logo que no llega en 8 s sale con iniciales, como en la imagen de la
  tabla: una imagen con un logo de menos es mejor que un botón atorado.

### Fuera de esta versión

- **Nombres de jugadores.** Los líderes del partido viven en la página
  Estadísticas, y el botón de la portada lleva ahí. Esta pantalla no enseña a
  ningún jugador (regla 7).
- **Un mapa dentro de la página.** Las sedes guardan un link corto de Google Maps,
  sin coordenadas: embeberlo pide una llave de API o capturar coordenadas.
- **El clima del partido.** Pide un servicio externo y las mismas coordenadas.
- **Que la liga esconda en un partido el link de un equipo**, por ejemplo una final
  con transmisión exclusiva. Hoy ninguno esconde al otro, a propósito (ver "Cómo
  verlo"); si un día hace falta, es una excepción del partido y va en una columna
  nueva, no en la lista de la liga.

## El calendario

`/torneos/:id` y `/categorias/:id/calendario`, el del modelo viejo, son a donde llega
casi todo el que abre la app. Hasta el 2026-11-06 se leían como un listado: tarjetas
verdes con el logo recortado en círculo, tres botones amarillos en cada una por jugarse
y 876 px de encabezados antes del primer partido, con dos barras de pestañas seguidas
que decían "Calendario". Se rehízo con lo que ya tenía la página de un partido, sin pedirle
a nadie un dato nuevo. Es la misma pantalla en las dos rutas: `CalendarViewer`.

### Cada partido es su portada, en chico

La tarjeta (`MatchCard.jsx`) es la cancha de noche de la portada: una end zone del
color de cada equipo con su nombre rotulado, los dos cascos, y entre ellos la hora o el
marcador. Mide 120 yardas por 53⅓, con 10 de end zone de cada lado, la proporción de un
campo real: 488 × 217 en una computadora y 319 × 142 en un teléfono. Esa proporción es
un piso: si un nombre muy largo no cabe, la cancha crece en vez de recortarlo.

- **La cancha es una sola.** La tarjeta usa los mismos `.mh-*` y las mismas piezas
  (`MatchField.jsx`) que `MatchHero`, y solo les cambia la medida. Lo que va entre los
  cascos se decide igual que en la portada (`centroDelPartido`), así que un partido
  terminado sin marcador dice "Marcador por capturar" en los dos lados, y en vivo se ve
  el marcador si ya lo capturaron. La tarjeta anterior decía "VS" en el primer caso y
  escondía el marcador en el segundo.
- **Un logo que no carga sale con iniciales**, como un equipo sin logo (`Casco`, desde
  el 2026-12-06, PD-45). Antes quedaba el cuadro de imagen rota dentro del disco, en el
  calendario, la portada de un partido, la página de una liga y el muro del home. Se
  recuerda la dirección que falló: si el equipo cambia de logo, el nuevo se intenta.
- **Se mide contra sí misma, no contra la ventana.** Con unidades de contenedor (`cqi`)
  es la misma en dos columnas, en una, en un teléfono y en Mi Cartelera, sin un juego de
  tamaños por pantalla.
- **Debajo va una placa con lo que no es del duelo:** a qué pertenece, la sede y el "¿Quién
  gana?". La jornada no se repite donde el encabezado ya la está diciendo; se ve en la
  vista por equipo, que es donde hace falta, y en Mi Cartelera.
- **La sede es la de `sedeDelPartido`,** con el texto libre de respaldo: es lo único que
  tiene la LFA, y su tarjeta no decía dónde se jugaba.
- **El voto va afuera del link.** La tarjeta era un `<a>` con botones adentro, que no es
  HTML válido y obligaba a detener la navegación en cada clic. Votar sigue siendo lo mismo
  que en la portada: el resultado se ve hasta después de votar.
- **Los dos colores van parejos.** Es la misma excepción de la imagen de un partido: en
  una pieza de dos equipos, los dos son los protagonistas. El partido siguiente lleva el
  filo amarillo, y el de en vivo, el rojo; ningún equipo lleva un trato que otro no tenga.
- **`teams.brand_color` también manda aquí.** Por eso viaja en las tres listas
  (`home_brand_color`, `away_brand_color`): sin él, el único equipo que lo capturó saldría
  de un color en su tarjeta y de otro en su partido.

### Lo demás se queda callado

Para que la tarjeta sea lo que se recuerde:

- **Una sola barra de pestañas:** Calendario, Posiciones, Ranking de predicciones y
  Quiniela entre amigos. Posiciones llega como una prop de `CalendarViewer` (`posiciones`)
  y la tabla se sigue pidiendo solo al abrirla, una vez por rama.
- **El encabezado se hizo chico.** El primer partido subió de 876 a 511 px en una
  computadora y de 940 a 547 en un teléfono, donde antes quedaba abajo del doblez.
- **"Compartir este torneo" solo sale cuando no hay calendario abierto.** Con el
  calendario abierto ya está "Compartir calendario", que lleva ese mismo link más el filtro
  que se esté viendo.
- **El panel dejó el negro por el verde noche** de la página de un partido. Lo comparte con
  la página de una liga, y cambió también allá: pasar de una a otra no debe cambiar de
  tono. Los `--mp-*` se subieron a `:root` para que los dos los lean.
- **El amarillo es para lo seleccionado y para lo que sigue.** Es la misma regla del botón
  de la portada: "Ver bracket" y los botones del voto pasaron a contorno, porque tres
  botones amarillos en cada tarjeta por jugarse no dicen nada.
- **Sin emojis en esta pantalla, salvo el trofeo del bracket.** Cada teléfono pinta uno
  distinto. La sede lleva su icono dibujado, y grupos y conferencias no llevan ninguno.
- **Los encabezados de jornada son una línea de cal**, de orilla a orilla del panel, no una
  caja: eran 19 cajas verdes en una temporada.
- **Las jornadas son una franja de cancha,** cada una una banda de podado con su número
  pintado como una yarda. Con el número ya no hace falta repetir "Jornada 3" abajo.
- **Cada equipo es una franja con su end zone a un lado** y el casco sobre el pasto. El
  recuadro no va completo de su color porque el color sale del casco: uno rojo sobre rojo
  desaparece.
- **Anton tiene un solo peso.** El negrita de un título lo inventa el navegador y la letra
  sale embarrada, como con sombra. Pasaba en "Calendarios" y en el título del bracket.

### Una temporada son 145 canchas

La primera versión tardaba 553 ms en pintar "Calendario completo", contra los 140–168 de la
tarjeta anterior, medidos en la compilación real y en una computadora. Quedó en **91 ms**:
más rápida que antes, con 60% más elementos en la página.

- **`content-visibility: auto`.** Las tarjetas fuera de pantalla no se calculan, y eso quitó
  unos 300 ms de estilos. Su altura es estimada hasta que se calculan, y por eso "Ver bracket"
  brinca en vez de deslizarse: el deslizamiento las iba calculando al pasar, el destino se
  le movía y en un teléfono se quedaba 900 px antes del bracket. Al brincar, las de en medio
  no se tocan, y sostener el destino 400 ms absorbe lo que empujan las de alrededor al
  calcularse (`llevarA`). Se midió 4 veces en escritorio y 4 en teléfono: siempre 8 px bajo
  el topbar. Bajar de 500 en 500 px no brinca.
- **Un `Intl.DateTimeFormat` por idioma, zona y opciones** (`formato()` en `matchDisplay.js`).
  `toLocaleString()` arma uno nuevo en cada llamada, y cada tarjeta pedía nueve. Con el caché,
  `getMatchParts` es 37 veces más rápida, y el repintado de cada 30 s sale más barato. Se
  comparó contra el código anterior en 40 zonas y tres años de fechas: 28,640 casos y ninguna
  diferencia.
- **Un logo ya leído se pinta desde el primer cuadro** (`useTeamPaint(…, { alInstante: true })`).
  Sin esto, cada cambio de filtro regresaba las tarjetas al verde por un instante. La portada
  no lo usa: al pasar de un partido a otro quiere ese instante, porque es lo que le da su
  entrada a los cascos.
- **El logo se pide al tamaño en que se ve,** y solo el de lo que está en pantalla. La tarjeta
  anterior bajaba los 66 originales de una temporada al abrir la página.

### Regresar a la tarjeta, e ir a lo que sigue

Una temporada mide 24,000 px y la lista va en orden de fecha a propósito, así que abre en la
Jornada 0 aunque ya vayan en los playoffs. Y hasta el 2026-11-06, regresar de un partido llevaba
hasta arriba: quien revisaba la Jornada 9 partido por partido volvía a empezar cada vez.

- **Regresar lleva a la tarjeta del partido,** centrada, con el foco y con el filtro que había.
  No se restaura el pixel, porque al regresar la lista se vuelve a pintar y lo que no está en
  pantalla tiene altura estimada. Se llega con `llevarA`, igual que a "Ver bracket".
- **El dato vive en el historial, no en un guardado aparte.** Al abrir una tarjeta,
  `recordarPartido` lo deja en el `location.state` de la entrada del calendario, antes de que el
  link abra el partido. Por eso el botón de atrás cae ahí, y por eso un calendario abierto de
  nuevo, por la liga o por un link compartido, se queda arriba: es otra entrada, sin ese dato.
  Los dos `setSearchParams` que corren al montarse pasan el `state`: sin eso lo borrarían antes
  de que lleguen los partidos.
- **Con las flechas de la portada se regresa al que se abrió,** porque cada partido es una entrada
  del historial, y atrás va pasando por ellos hasta el calendario.
- **"Ver calendario completo" y la ruta de arriba de la portada hacen lo mismo con el partido que
  se está viendo.** Así también sirven a quien llegó por un link de WhatsApp: cae en la tarjeta
  de ese partido y no en la Jornada 0.
- **"Ir a lo próximo" lleva a lo que sigue en la lista que se está viendo.** Viendo un equipo, al
  siguiente de ese equipo. Si algo se está jugando, va primero y el botón dice "Ir al partido en
  vivo" (`partidoSiguiente`). No sale si no hay nada por jugarse, si no hay lista a la vista o si
  lo que sigue ya está en la primera fila. Es el único botón amarillo de la pantalla, porque
  es justo lo que el amarillo quiere decir aquí.
- **Un programado con fecha pasada ya no se lleva el "Próximo".** En una categoría sin estado
  automático un partido se queda programado para siempre, y el aviso amarillo salía en uno de
  hace semanas (`partidoProximo`).

### Las imágenes del calendario

Son dos, desde el 2026-12-23, y cada una tiene su botón **Generar imagen** junto al título:
la de **una jornada completa**, en "Ver por: Jornada", y la de **la temporada completa de un
equipo**, en "Ver por: Equipo". Se dibujan en el navegador con canvas 2D, en publicación
(1080×1350) y en historia (1080×1920), y se comparten o se descargan. El texto que las
acompaña lleva el link de ese mismo filtro. No tocan el backend: dibujan los partidos que
la pantalla ya tiene.

Van sobre la cancha de pie de la tabla de posiciones (`utils/shareCardField.js`): el título
en la end zone de arriba, el pie en la de abajo y, entre las dos, una franja de pasto por
partido. El alto de cada franja sale de cuántos partidos hay.

- **No pueden decir otra cosa que la tarjeta.** La hora, el marcador, "Marcador por
  capturar", la jornada, la sede y la conferencia salen de las mismas funciones que pintan
  `MatchCard.jsx`. Lo que se arma con ellas vive en `calendarImageFormat.js`, sin canvas y
  con sus pruebas.
- **La zona horaria se dice una vez, al pie.** El partido que se juega en otra lo dice junto
  a su hora, y una jornada ya jugada no lleva ninguna.
- **La fecha de corte va mientras algo pueda cambiar.** Con todos los marcadores finales, "Al
  23 de diciembre" en una jornada de octubre solo haría dudar de cuándo se jugó.

**La de una jornada es de la competencia** (`weekShareCard.js`):

- **Es neutra, como la tabla:** las end zones son de nadie y todos los partidos van iguales.
- **Cada día lleva su banda** ("SÁBADO 3 DE OCTUBRE"), nunca más alta que un partido.
- **El local a la izquierda, el visitante a la derecha y en medio la hora o el marcador.** En
  publicación, con tres partidos o menos cada nombre va debajo de su casco, y hasta unos diez
  la sede tiene su propia línea. Con más, la sede va debajo del local, que es quien recibe, y
  la conferencia debajo del visitante: así el marcador se queda con el alto del renglón. Desde
  unos 21 las dos se sueltan, porque ya no se leerían; la jornada más grande de hoy trae 16.
- **El que ganó va en amarillo y el que perdió se apaga**, como en el bracket: entre dieciséis
  renglones hay que encontrar al ganador de un vistazo. En vivo van los dos iguales.

**La de la temporada es de un equipo** (`seasonShareCard.js`):

- **La cancha es la suya.** Es la excepción a las end zones de nadie: van del color que la app
  ya usa para él, con su nombre rotulado en la de arriba. Sale igual para cualquier equipo,
  así que no toma partido. Su casco va en grande sobre el pasto y nunca sobre su color: uno
  guinda en una end zone guinda se pierde.
- **Un renglón por partido:** la fecha y la jornada, el rival, LOCAL o VISITA y dónde, y cómo
  quedó, con los puntos del equipo primero. G, P y E llevan las tres formas de "Cómo llegan",
  sin verde ni rojo.
- **No lleva récord.** Qué partidos cuentan lo sabe la tabla de posiciones, no esta lista: los
  playoffs y los scrimmages no cuentan. Una imagen con otro número que la tabla sería peor que
  una sin número.
- **Su conferencia se dice una vez, arriba**, sacada de sus partidos que no son un cruce. La
  del rival en un cruce no sale.
- **Los rivales llevan su logo de local** aunque jueguen de visita: el otro mira al lado
  contrario, y en una lista los cascos saldrían encontrados.
- **Con más de 18 partidos** (25 en historia) cada renglón va en una sola línea. Hoy el que
  más tiene son 12.

Lo que encontró verlas con los datos reales de siete torneos:

1. En un renglón apretado la sede tocaba la línea de yarda. El nombre y su texto chico van
   centrados por sus mayúsculas, que es lo que se ve, y se corren lo justo si un acento o una
   coma tocaría una línea (`centrarEnRenglon`).
2. La sede de la final de la LFA 2025, de 84 letras, salía con "…". La que no cabe se parte en
   dos, y achica solo la suya.
3. Safari no siempre tiene `letterSpacing` en canvas, y sin él el nombre rotulado saldría
   junto y corrido: va letra por letra.

### Fuera de esta versión

- **Un partido suelto deja media fila vacía.** Pasa cuando uno reprogramado forma su propio
  tramo: es cierto, y se prefirió a estirar la tarjeta y perder la proporción.
- **El ranking y la quiniela siguen en el verde de `--card`,** sobre el panel nuevo.
- **La imagen de una jornada de un solo grupo,** que en "Ver por: Grupo" sí se puede filtrar, y
  un botón en cada encabezado de "Calendario completo".
- **Sin probar en un teléfono real ni en Safari,** tampoco las imágenes. `content-visibility` llegó a Safari en la 18:
  antes se ignora, y solo se pierde lo rápido.

## La página de una liga

`/ligas/:slug` (`LeaguePage.jsx`) es a donde llega quien busca una liga, y antes era
una foto. En una computadora la portada de ONEFA ocupaba 1032×774 px: el nombre de la
liga quedaba abajo del doblez, los equipos empezaban a 1,500 px y los calendarios
estaban detrás de una pestaña cerrada. Los contactos vivían en una ventana que se abría
tocando el logo, y nada decía que el logo se podía tocar.

### Lo que la ordena

Tres preguntas de quien llega, con la respuesta a la vista y sin tocar nada:

- **¿De quién es esto?** El encabezado: logo, nombre, qué es y dónde juega.
- **¿Cómo los contacto?** Los botones, junto al nombre.
- **¿Cuándo se juega y quién juega?** Los calendarios y los equipos, justo abajo.

En una computadora las tres caben en la primera pantalla: el calendario empieza a
563 px. Todo lo que traía la ventana del logo ya está en la página, así que la ventana
se fue: dos lugares para lo mismo son uno de más.

### El encabezado es una tarjeta del calendario

La misma cancha, a escala de portada (`LeagueHero.jsx`): la end zone con el nombre
rotulado, la línea de gol y la portada de la liga. Pasar de la liga a su calendario no
cambia de idioma. El nombre va en Anton, lo más grande que quepa (`--len`, de
`largoDelNombre`); antes salía en Inter, porque la página nunca le puso fuente a su
`h1`.

El color de la end zone sale del logo de la liga, con la misma lectura que el de un
equipo (`useTeamPaint`): nadie captura nada, y si la liga cambia de logo su página
cambia sola. No va contra que CFBAMX sea un medio neutral: en su página, la liga es el
único protagonista y no hay nadie frente a quien tomar partido.

Ese color va al **34 %** sobre el verde noche, y no es a ojo. Medido contra 906 colores
con la misma `pinturaDeZona` de la app, a 48 % la letra de cal bajaba a 3.45:1 sobre un
logo amarillo, y el gris de `--mp-gris` reprobaba en 4 de cada 10 colores. A 34 % la cal
da 5.37:1 en el peor caso. Por eso la nota y la región van en cal al 86 % (4.45:1 en el
peor, a media altura, y la nota va sobre el oscurecido de abajo) y no en gris, y el
sello de "Liga verificada" no va en amarillo: sobre un logo amarillo se pierde, y
competiría con el único amarillo de la página.

### La portada no se recorta

Una portada puede ser una foto o un flyer con texto hasta las orillas, como la de PFL,
y no hay forma de saber cuál es. Un banner recortado le habría cortado el "KICK OFF 03
OCT". Así que su espacio se mide con su propia proporción: `onLoad` la lee y la pasa al
CSS en `--proporcion`. De lado mide 340 px de alto, o menos si es tan ancha que no
cabría en el 60 % del panel.

- **Además se ve más nítida.** `routes/upload.js` limita toda imagen a 800 px, y antes
  se estiraban a 1032. De lado ahora se pintan a 453, 509 y 619 px de ancho.
- **De lado solo si cabe** (`encabezadoApilado`): con pantalla de 1000 px o más, portada
  de hasta 2:1 y nombre y descripción cortos. La portada de Facebook, 2.6:1, se haría
  tira; un nombre largo estiraría el encabezado y dejaría la portada nadando en su
  columna. Lo demás va apilado: la portada de orilla a orilla y el texto debajo.
- **`object-fit: contain` en todos los casos.** La regla es de verdad, no casi: si el
  texto crece más que la portada, o en una tableta, donde una foto 4:3 mediría más que
  la pantalla, la imagen se queda entera y lo que sobra lo llena ella misma, difuminada
  (`imagenAjustada` a 64 px). Dos barras negras parecen un error.
- **Sin portada, o con el link roto,** queda la cancha de noche vacía. En un teléfono no
  aporta nada y se quita.
- **La página de un torneo sigue la misma regla desde el 2026-12-06** (PD-44). Su portada
  (`tournaments.logo_url`) va siempre apilada, encima del encabezado del calendario: entera,
  sin estirar, de hasta 420 px de alto y con los lados llenos de ella misma, difuminada
  (`.lp-hero-portada`). La del TAZÓN MÉXICO 2025, de 800×534, se estiraba a 1032×689 y el
  nombre del torneo empezaba a 846 px; ahora se pinta a 629×420 y el nombre empieza a 578.
  Con el link roto no queda nada. Sus equipos van dentro del panel, en `TeamStrip` y en el
  orden con acentos, como los de su liga. Esa lista sale solo antes de elegir categoría o
  rama, y hoy ningún torneo público tiene más de una rama: se probó simulando una segunda.

### Los contactos

Los botones llevan el logo de cada red (`LeagueContacts.jsx`), en un solo color: se
reconocen antes de leerse, y ninguna grita más que otra. El orden es el de quien viene a
contactar: WhatsApp, sitio web y luego las redes. Una liga sin contactos no enseña nada:
a un visitante no le sirve saber qué le falta capturar a la liga.

`linkDeWhatsApp` arregla un bug viejo que estos botones habrían dejado a la vista:
`wa.me` necesita la lada de país y el formulario pide diez dígitos ("Ej. 5512345678"),
así que el "55 5541 1027" de ONEFA armaba un número de Brasil. Diez dígitos son un número
de México y se les pone el 52. Lo que no sea http(s) no llega al `href`, aunque ya esté en
la base.

La nota "Este espacio aún no es administrado oficialmente por la liga" se queda, más
chica, debajo de los botones. Importa más que antes: con los contactos a la vista, alguien
podría creer que esta es la página oficial.

### Calendarios, equipos y sedes

- **Los calendarios no van en una pestaña.** Son lo que más se viene a buscar. La temporada
  más reciente va en una franja de cancha con el único amarillo de la página, "Ver
  calendario", y las anteriores en recuadros (`calendariosDeLiga`). Dos torneos del mismo
  año son los dos la temporada vigente. La pestaña decía "Calendarios" y su título
  "Campeonatos": ahora la cosa tiene un solo nombre.
- **Cada equipo va en la franja del filtro "Equipo" del calendario** (`TeamStrip.jsx`, la
  misma pieza). Las tarjetas verdes eran de otra app sobre el panel nuevo, y el casco va
  sobre el pasto, sin recortarlo en un círculo. Todos llevan el mismo trato.
- **El orden es con acentos** (`equiposEnOrden`): el `ORDER BY` de la API manda "ÁGUILAS"
  después de "ZORROS". Es el mismo orden del filtro.
- **Equipos y sedes comparten lugar.** Son dos títulos que se eligen, para que en un
  teléfono las sedes no queden abajo de 34 equipos. Sin sedes capturadas no hay qué
  elegir: LFA y PFL ya no enseñan un "Sin sedes todavía".
- **Cada sede es el recuadro del filtro "Sede".** Solo 7 de las 33 de ONEFA tienen foto, y
  una cuadrícula con unas cuantas fotos se ve dispareja: la foto se queda en su ficha.
- **"12 estados".** La región se dice como la capturó la liga, pero doce estados no caben
  en un renglón: con más de tres se dice cuántos son (`regionDeLiga`), y la lista completa
  queda en el `title`.

### La vista previa de una liga sin publicar

**Decidido el 2026-11-08, a pedido de Alfredo.** Una liga nace privada y la publica
CFBAMX cuando ella lo pide (ver "Organizaciones: publicar y verificar"). Hasta ese día,
"Ver mi página", en el Perfil de su panel, le contestaba "No encontramos esta liga" a quien
la administra: la página pública solo existía con `leagues.is_public`, también para su
dueño. Justo quien está armando su liga para pedir que la publiquen no podía ver cómo iba a
quedar, ni sacar la imagen de su tabla.

Ahora una liga sin publicar se abre entera para quien la administra, como la verá el
público:

| Quién | Ve la liga sin publicar |
|-|-|
| Dueño y administrador de la liga | Sí, con el aviso de vista previa |
| El admin de la plataforma | Sí, con el mismo aviso: es quien decide publicarla, y el "Ver" de su panel también llevaba a "No encontramos esta liga" |
| Tesorero y visor de la liga | No |
| Cualquier otro, con o sin sesión | No: el mismo 404 de una liga que no existe |

- **Es la misma página, no una copia.** Cambió la puerta y nada más: las ocho lecturas
  públicas que preguntaban `is_public` —la liga, sus equipos, sus sedes, el torneo, la
  tabla, el bracket, lo que rodea a un partido y el roster público— ahora preguntan "¿es
  pública, o la administras?" (`puedeVerLiga`, en `utils/orgMembers.js`) y llevan
  `optionalAuth`. Es el modelo que ya tenía una organización privada. Por eso funciona todo
  lo de la página pública sin tocarlo: generar imagen, el bracket, el ranking. Y lo que ve
  quien la administra es lo que va a ver el público: el roster recortado, la foto solo si la
  categoría la permite, la tabla con lo publicado. Una vista previa armada aparte se habría
  separado de la página de verdad en cuanto alguien cambiara una de las dos.
- **Dueño y administrador son el permiso `perfil`**, no una lista de roles: la página es el
  perfil de la liga a la vista, y "Ver mi página" vive en la sección Perfil, que pide ese
  permiso. El visor y el tesorero no deciden qué publica la liga. Quien se quedó con la liga
  en `owner_user_id` sin fila en `organization_members` entra igual que en las guardas
  (`guardaDeLiga`).
- **El aviso.** Arriba de la página de la liga, de un torneo y de un roster: *"Vista previa.
  Esta liga todavía no es pública: el público no ve esta página hasta que CFBAMX la
  publique."* Desde su sesión la ve igual que siempre, y sin el aviso no tendría cómo saber
  que nadie más la ve: mandaría el link por WhatsApp y a los demás les saldría "No
  encontramos esta liga". Lo decide el backend, con `preview: true` en la respuesta, y no la
  pantalla adivinando por los permisos de la sesión: el admin de la plataforma no trae en su
  sesión las ligas que revisa.
- **El partido.** Su página ya se veía por su link en una liga sin publicar (ver "La página
  de un partido"), pero sin lo que sale de la tabla. Quien administra la liga ve también eso
  —cómo llegan, la jornada, los enfrentamientos anteriores—, y el aviso dice qué parte es
  solo suya: *"el público ve este partido, pero no cómo llegan los equipos, sus
  enfrentamientos anteriores ni el resto de la jornada"*. Sale solo si de verdad hay algo de
  eso: un partido sin rama no trae nada. Los enfrentamientos anteriores cuentan los de ligas
  públicas **y los de esta
  misma liga**, que son los que el público verá cuando se publique; los de otra liga
  privada, no.
- **Compartir sigue ahí.** "Compartir este torneo", "Compartir calendario" y "Compartir" en
  un partido copian el link que va a servir el día que se publique, y el aviso ya dice que hoy
  no le abre a nadie más. Las imágenes no llevan el aviso: una imagen lleva los datos de la
  pantalla, no sus controles (ver "La imagen para compartir"), y lo que dice es cierto aunque
  la liga no sea pública.
- **No sale de esa puerta.** El home, la lista de ligas, el sitemap, la tarjeta del link en
  WhatsApp (`api/social-preview.js`) y los equipos del home no mandan sesión, y siguen sin la
  liga.
- **No queda donde otro la alcance.** El service worker no cachea `/api/`, entre el navegador
  y Render no hay ningún caché, y el backend no manda `Cache-Control`, así que el navegador
  vuelve a preguntar cada vez: lo que recibe quien la administra no se le sirve a otra sesión.

### Fuera de esta versión

- **Pedir la publicación desde el aviso.** El aviso informa y no lleva botón: la solicitud
  vive en el Perfil del panel, de donde viene "Ver mi página".
- **La lista de estados no se alcanza en un teléfono:** el `title` solo sale con cursor.
- **El tope de 800 px de `routes/upload.js`** se nota solo en una portada apilada en una
  computadora, que se estira a 1032. Subirlo cambia también los logos, que pasan por ahí.
- **Sin probar en un teléfono real ni en Safari.** `cqw` y `color-mix` llegaron a Safari
  en la 16: antes, el nombre se queda en 56 px y la end zone en el verde noche del panel.

## Monetización (afiliados de viaje)

La plataforma monetiza mediante comisión de afiliado en dos accesos de "Cómo llegar", en `MatchPage`: Hotel y Vuelo. Ninguno de los dos vende nada directamente — ambos mandan al usuario a un tercero (Booking.com, Aviasales) que sí procesa la reserva y el pago; CFBAMX solo cobra comisión cuando esa reserva se completa.

Todo corre a través de una sola cuenta de **Travelpayouts** (red de afiliados de viaje), sin necesidad de tener una empresa constituida — basta con RFC persona física con actividad empresarial para poder facturar la comisión más adelante.

### Hotel — link limpio, sin comisión activa por ahora

- `buildHotelSearchUrl()` en `matchServices.js` arma un link normal a `booking.com/searchresults.html` con la ciudad de la sede y la fecha del partido — sin ningún ID de afiliado hardcodeado.
- **Travelpayouts Drive se quitó de `frontend/index.html`** (septiembre 2026): era el script que detectaba ese link en el navegador del usuario y le agregaba el marcador de afiliado automáticamente. Se quitó porque también insertaba contenido/ofertas por su cuenta (anuncios, en la práctica) y Brave Shields lo bloqueaba de cualquier forma. **Efecto: el botón Hotel hoy no genera ninguna comisión** — el link sigue funcionando normal para el usuario, solo que sin marcador de afiliado.
- La variable de entorno `VITE_HOTEL_AFFILIATE_ID` sigue en el código como alternativa: si se configura con un ID de afiliado **directo** de Booking.com (sin pasar por Travelpayouts ni por ningún script de terceros), `buildHotelSearchUrl()` le agrega el parámetro `aid` directo a la URL. Antes debía quedar vacío para no chocar con Drive; ahora que Drive no existe, ya se puede configurar sin conflicto. **Pendiente**: conseguir ese ID (ver "Pendientes abiertos").

### Vuelo — widget embebido de Aviasales

- El botón "Vuelo" (`FlightSearchWidget.jsx`) abre, en una ventana sobre la página del partido, el widget "Flights Search Form" de Aviasales (vía Travelpayouts) — el usuario busca y compara sin salir de la página; solo sale del sitio al momento de reservar.
- El **destino** viene pre-cargado según la ciudad de la sede, resuelta a código IATA con el diccionario `IATA_BY_CITY` (`matchServices.js` — cubre las ciudades mexicanas con aeropuerto más comunes para sedes de ligas; si una sede real no aparece ahí, el botón de Vuelo no se muestra — nunca se manda un destino adivinado).
- El **origen** no se pide — Aviasales lo detecta por la IP del usuario.
- La **fecha** no se puede pre-cargar (este tipo de widget no lo soporta); se le muestra al usuario la fecha del partido como texto de referencia arriba del formulario, para que la ajuste ahí mismo.
- El código base del widget (`AVIASALES_WIDGET_BASE_SRC` en `FlightSearchWidget.jsx`) incluye el marcador de afiliado (`shmarker`) y el diseño configurado en Travelpayouts (Tools → Search Forms). Si se vuelve a generar el widget desde su panel con otro diseño, hay que actualizar esa constante con el código nuevo completo.
- A diferencia de Booking, Aviasales no requirió aprobación manual — quedó activo automáticamente al registrarse en Travelpayouts.

### Pendiente del lado de la cuenta (no de código)

- Conseguir un ID de afiliado directo de Booking.com y configurarlo en `VITE_HOTEL_AFFILIATE_ID` (ver "Hotel" arriba y "Pendientes abiertos") — es lo único que falta para que el botón Hotel vuelva a generar comisión, ahora que ya no depende de Travelpayouts Drive ni de su aprobación de programa.
- ~~Configurar método de pago (payout)~~ — hecho, ya está configurado a PayPal.

## Cobranza (estado de cuenta liga → equipos)

Primer sistema de la plataforma que mueve dinero. La liga cobra cada semana a sus
equipos (campo, arbitraje, transmisión, inscripción, multas) y aquí lleva ese
registro en vez de un Excel + WhatsApp.

### Modelo — libro append-only

Todo vive en una tabla, `team_ledger_entries` (`config/schema/05-billing.js`), una fila por
movimiento. **Un movimiento nunca se edita ni se borra.** El saldo de un equipo
**no se guarda** — se calcula sumando sus movimientos (`computeBalance` en
`routes/billing.js`). Saldo negativo = el equipo le debe a la liga.

- `kind = 'charge'` — un cargo. `status`: `open` → `settled` (cuando el equipo ya
  no debe nada) o `void` (cancelado).
- `kind = 'payment'` — un pago que la liga registra que recibió. En la V1 nace
  `confirmed` (no hay flujo de "pendiente de aprobar").
- `kind = 'adjustment'` — corrección. Al **cancelar** un cargo o pago se marca el
  original `status = 'void'` (solo para que deje de mandar recordatorios) y se
  inserta un `adjustment` con `direction` `credit`/`debit` y `reverses_entry_id`
  apuntando al original. Así el libro conserva las tres filas y el saldo cuadra.
- `batch_id` agrupa los cargos creados en un mismo alta — es lo que permite el
  botón "repetir jornada anterior". Los cargos de un lote comparten
  categoría/concepto/vencimiento pero **cada equipo puede tener su propio monto**
  (un equipo con 3 categorías juega más partidos y paga más que uno con 1).

### El monto es por equipo

El alta de cargos (`ChargeForm`) tiene una **tabla con un renglón por equipo y su
casilla de monto**. Un "monto base" rellena la columna de un jalón; luego se ajusta
lo que haga falta. El botón **"Calcular por # de partidos"** llena la columna
automáticamente: eliges torneo y/o jornada y una cuota por partido, y el sistema
pone `cuota × (partidos de ese equipo en el filtro)` — usa
`GET /leagues/:leagueId/match-counts`, que cuenta por `team_id` o por nombre contra
`matches` (no-borrador) de las categorías filtradas. Equipos sin partidos quedan en
$0 y se omiten. El cuerpo del POST es `{ items: [{team_id, amount}], category,
concept, due_date, week_label?, note? }`. "Repetir" reusa el monto de cada equipo
del lote original.

### Endpoints — `routes/billing.js` (`/api/billing`)

| Método | Ruta | Quién |
|-|-|-|
| `GET` | `/leagues/:leagueId/overview` | liga — tabla de equipos con saldo, vencido, próximo vencimiento, lotes recientes, torneos y jornadas |
| `GET` | `/leagues/:leagueId/match-counts` | liga — partidos por equipo (filtros `tournament_id`, `week_label`) para la calculadora de montos |
| `GET` | `/leagues/:leagueId/teams/:teamId/entries` | liga — libro de un equipo |
| `POST` | `/leagues/:leagueId/charges` | liga — crea 1..N cargos con monto por equipo (`items`), un `batch_id`, notifica a cada equipo |
| `POST` | `/leagues/:leagueId/charges/repeat` | liga — repite un `batch_id` con nueva fecha, respetando el monto de cada equipo |
| `POST` | `/leagues/:leagueId/teams/:teamId/payments` | liga — registra un pago recibido |
| `POST` | `/entries/:id/void` | liga — cancela un cargo/pago (2 escrituras); rechaza un pago reportado (1 escritura, sin ajuste) |
| `POST` | `/entries/:id/confirm` | liga — confirma un pago que reportó el equipo |
| `PATCH` | `/leagues/:leagueId/settings` | liga — prende/apaga los recordatorios automáticos |
| `GET` | `/teams/:id/leagues` | equipo — las ligas con las que tiene cuenta, cada una con su saldo |
| `GET` | `/teams/:id/statement` | equipo — su estado de cuenta con una liga (`?league_id=`) |
| `POST` | `/teams/:id/report-payment` | equipo — reporta un pago con comprobante (nace `pending`); `league_id` en el cuerpo |
| `POST` | `/teams/:id/withdraw-payment` | equipo — retira su propio reporte antes de que se lo confirmen; `league_id` en el cuerpo |

Permisos: los endpoints de liga piden `cobranza_liga` en la liga
(`leagueBillingRequired`) y los del equipo, en el equipo (`teamBillingRequired`).
Por estos últimos la liga que creó al equipo pasa solo mientras no lo entrega:
después, su cuenta con él la ve por los suyos, y la que el equipo tenga con otra
liga no la ve por ninguno. Un equipo nunca
puede ver la cuenta de otro, y solo puede retirar lo que reportó él mismo
(`created_by_side = 'team'`), no lo que capturó la liga. Nada de cobranza aparece
en el sitio público.

### Un equipo puede deberle a varias ligas

**Construido el 2026-09-21.** El README venía prometiendo desde el 2026-09-20
que "un equipo puede participar en torneos de varias ligas a la vez". Para el
calendario y la tabla ya era cierto; para el dinero no, y esta sección es lo que
lo hizo cierto.

**Qué estaba clavado.** El libro nunca fue el problema:
`team_ledger_entries` guarda `(league_id, team_id)` desde que existe, así que
siempre supo distinguir ligas. Lo que estaba clavado era todo lo que lo rodeaba,
y siempre por la misma columna, `teams.league_id`:

- `teamInLeague()` validaba con `WHERE id = ? AND league_id = ?`.
- El panorama de la liga y las dos rutas de cargos listaban equipos con
  `WHERE league_id = ?`.
- El equipo tenía **un solo** estado de cuenta, sin forma de decir de cuál liga.

**Qué contesta ahora "¿a qué ligas le puede deber este equipo?".** La membresía,
`league_teams` — la tabla que ya decía "este equipo es de la casa de esta liga"
— **unida a las ligas que ya tienen movimientos suyos**:

```sql
WHERE l.id IN (SELECT league_id FROM league_teams        WHERE team_id = ?)
   OR l.id IN (SELECT league_id FROM team_ledger_entries WHERE team_id = ?)
```

La segunda mitad no es un detalle: sin ella, **una liga podría hacer desaparecer
una deuda sacando al equipo de su roster**. El saldo se sigue calculando sumando
el libro (regla 5), así que el dinero no se iría a ningún lado — pero el equipo
dejaría de verlo, que para el caso es igual de malo. Un equipo al que ya se le
cobró sigue viendo esa cuenta aunque ya no juegue ahí, hasta que quede en cero.

> **`league_teams` no se llenaba sola, y ese era el bloqueador real.**
> `POST /manage/leagues/:leagueId/teams` escribía `teams.league_id` y nada más:
> la fila de `league_teams` solo aparecía en el **siguiente arranque** del
> servidor, por el backfill de `initSchema()`. Mientras la cobranza validaba con
> la columna vieja eso no se notaba; al cambiar de tabla, un equipo recién
> creado habría dejado de ser cobrable hasta el próximo deploy. Por eso ese
> endpoint ahora inserta también en `league_teams`, y es el cambio que convierte
> a esa tabla en la fuente de verdad en vez de una copia que se repara sola.

**Cómo se pide la liga, sin romper nada al desplegar.** Ninguna URL cambió, a
propósito: renombrar rutas tiene ventana de incompatibilidad (ver "Fase B") y
aquí no hacía falta pagarla. Las tres rutas del equipo aceptan la liga como
parámetro opcional —`?league_id=` al leer, `league_id` en el cuerpo al
escribir— y cuando no viene:

- **una sola liga** → se usa esa, que es lo que hacía antes y cubre a todos los
  equipos que existen hoy;
- **varias** → `400` pidiendo cuál, en vez de adivinar y cobrarle a la
  equivocada;
- **ninguna** → el estado de cuenta vacío de siempre.

Así un cliente viejo durante los ~80 segundos del despliegue sigue funcionando
igual, y el único caso que no cubre —un equipo con dos ligas y la pestaña sin
recargar— todavía no existe.

**Dos reglas que se volvieron por liga, no por equipo.** Las dos eran correctas
mientras un equipo tenía una sola liga y las dos se vuelven bugs en cuanto tiene
dos:

1. **"Un pendiente a la vez"** ahora es uno **por liga**. Tener un pago en
   revisión con la liga A no puede impedir reportarle a la B: la razón de esa
   regla es no llenarle a **una** liga la bandeja de duplicados, y esa bandeja
   es de cada quien.
2. **Retirar un pago** filtra por liga. Antes `withdraw-payment` buscaba
   *cualquier* pendiente del equipo (`WHERE team_id = ?`, sin liga), así que con
   dos ligas habría retirado el de la otra — el equipo le retira a la A y el
   pago que desaparece es el de la B. Era un bug latente, sin fuga hoy porque
   nadie tiene dos ligas todavía.

**En pantalla.** Con una sola liga, la sección se ve **exactamente igual que
antes**: no se le agrega un selector a quien no tiene nada que elegir. Con
varias, arriba aparece una fila de pestañas —una por liga, con su saldo— y todo
lo de abajo (saldo, vencimiento, movimientos, reportar pago) es de la liga
seleccionada.

### Conciliación — el equipo reporta, la liga confirma

Ya no solo escribe la liga. Los **cargos** siguen siendo suyos, pero un **pago**
lo puede registrar ella (nace `confirmed`) o reportarlo el equipo con su
comprobante (nace `pending`). Es el mismo mecanismo que un papá con su club, un
nivel arriba, y resuelve el mismo problema: dejar de perseguir capturas de
pantalla en WhatsApp para capturarlas a mano.

- `POST /billing/teams/:id/report-payment` (`teamBillingRequired`) — el equipo
  reporta. El comprobante sube por el `POST /api/upload` de siempre, porque aquí
  sí hay sesión (el papá no tiene cuenta y por eso necesitó su propio endpoint).
- `POST /billing/entries/:id/confirm` — la liga confirma; ahí sí mueve el saldo.
- `POST /billing/teams/:id/withdraw-payment` — el equipo retira su propio
  reporte. Existe porque solo se permite **un pendiente a la vez** (para no
  llenarle la bandeja a la liga de duplicados), y sin poder retirarlo quien
  tecleó 500 en vez de 5000 se quedaba atorado esperando un rechazo ajeno. Lo
  mismo se agregó del lado del papá
  (`POST /player-billing/statement/:shareToken/withdraw-payment`).
- Rechazar dispara `billing_payment_rejected` a la bandeja del equipo con el
  motivo — si no, se queda creyendo que ya quedó.

Los cuatro estados de un pago, que es donde está todo el cuidado:

| status | ¿suma al saldo? | ¿lleva ajuste de reversa? |
|---|---|---|
| `pending` | no | — |
| `rejected` | no | **no** |
| `withdrawn` | no | **no** |
| `confirmed` / `settled` | sí | — |
| `void` (un confirmado que se canceló) | **sí** | **sí** |

Ese último renglón es el que engaña: un pago cancelado sigue sumando `+amount`
porque su cancelación ya metió un `adjustment` de signo contrario; excluirlo
restaría el monto dos veces.

**Por eso `rejected` y `withdrawn` necesitan estado propio y no pueden compartir
`void`.** La primera versión les ponía `void` y el saldo se inflaba por el monto
completo: dejaban de contar como `pending`, empezaban a sumar como pago, y nadie
había creado el ajuste que los revirtiera (correctamente, porque nunca se
abonaron). El recorrido de punta a punta lo cazó — a Carlos le rechazaban un
pago de 1,500 y su adeudo pasaba de 1,500 a cero.

Retirar, además, solo alcanza a lo que reportó uno mismo (`created_by_side`), no
a lo que capturó el cobrador.

En el frontend: bandeja "pagos por confirmar" arriba de todo en
`BillingLeaguePanel` (es lo único de la pantalla que pide una acción hoy), y
botón "Ya pagué — reportar pago" en la sección "Con la liga" del panel del
equipo. `ReportPaymentForm` se generalizó para servir a los dos niveles: recibe
`uploadProof` y `submitPayment` como funciones, en vez de existir dos
formularios casi idénticos que se desincronizan en cuanto se toca uno.

### Recordatorios

`utils/billingReminders.js` (`runBillingReminders`) se ejecuta en el bloque
**diario** de `POST /api/notifications/trigger` — el mismo cron externo que ya
manda los avisos de partidos, sin configuración nueva. Una vez al día lo llamen
las veces que lo llamen; ver "Cadencia del cron". Solo corre para ligas con
`billing_reminders_enabled = TRUE`. Cadencia fija: "por vencer" una vez cuando
faltan ≤3 días; "vencido" cada 3 días, hasta 4 veces. Todo va a la bandeja in-app
del equipo (tabla `notifications`, tipos `billing_charge_new` / `billing_due_soon` /
`billing_overdue` / `billing_payment_recorded` / `billing_charge_voided`), sin push
ni correo. Lo leen, en "Mis notificaciones", quienes tienen `cobranza_liga` en el
equipo — dueño, administrador y tesorero; ver "Notificaciones".

**Cancelar un cargo tiene su propio aviso**, `billing_charge_voided` ("↩️ Cargo
cancelado"), desde el 2026-12-06. Antes salía con el tipo del pago y la bandeja
lo anunciaba como "✅ Pago registrado", aunque el título dijera "canceló un
cargo" (PD-47). Los avisos de antes se quedan con su tipo (regla 4). Y sale una
sola vez: cancelar otra vez el mismo cargo nunca creó otro ajuste, pero sí
volvía a avisar.

Si una corrida de recordatorios falla, no se pierde el día: devuelve su error,
el cron lo reporta y la siguiente llamada lo reintenta (ver "Cadencia del cron").

### Frontend

- `pages/BillingLeaguePanel.jsx` — `/panel/liga/:id/cobranza`, la sección Cobranza
  del panel de una liga desde el 2026-11-07 (ver "El panel de una liga"): conserva su
  ruta, sus cifras van en el marcador de arriba y lo de adentro no cambió.
  Registrar cobro (`ChargeForm`, con tabla de monto por equipo + calculadora por
  partidos), repetir jornada (`RepeatChargeModal`), registrar pago (`PaymentForm`),
  ver movimientos, cancelar.
- `pages/TeamStatementPanel.jsx` — `/panel/equipo/:id/estado-de-cuenta`, solo
  lectura. El saldo también se asoma en el encabezado del panel del equipo.
- `Dashboard.jsx` — "Mi cartelera" y "% de aciertos" solo se muestran en "Mi panel"
  (`/panel`), no al entrar a una liga o equipo.

### Fuera de la V1

Cobro en línea (pasarela — ver Fase 2 de "Roadmap de negocio" más abajo);
facturación/CFDI; pago de la liga a árbitros; desglose por jugador; suspender a
un equipo por adeudo.

~~El equipo reportando pagos con comprobante para que la liga confirme/rechace~~
— **hecho**, ver "Conciliación" aquí abajo.

~~Pendiente: una pasada de estilo a `BillingLeaguePanel`~~ — **hecho**. La pantalla
adoptó las piezas que nacieron para el panel del equipo y borró su copia de cada
una: `.data-table` (en vez de la clase `billing-table`, que no existía en ninguna
hoja de estilo), `LedgerEntryList` (en vez de un `LedgerList` interno que pintaba
lo mismo con otros estilos), `utils/money.js` (en vez de `money`/`fmtDate`/
`balanceColor`/`balanceText` repetidos ahí) y `ConfirmDialog` en lugar del
`window.confirm` del navegador, que no podía decir qué movimiento se estaba
cancelando ni pedir el motivo. Se le agregó además la tira de KPIs (por cobrar,
vencido, % al corriente), derivada de las filas que el overview ya devolvía, sin
pedirle nada nuevo al backend.

La forma de este libro **sí** se reusó en **equipo → jugador** (ver "Cuotas del
club" más abajo), pero en una tabla hermana (`club_ledger_entries`), no en esta:
aquí `league_id`/`team_id` son `NOT NULL`, los índices están afinados para
liga→equipo y `billingReminders.js` barre esta tabla completa. Lo que se reusó
fue el modelo — append-only, cancelación por reversa, saldo calculado — no las
filas. El préstamo terminó yendo en las dos direcciones: la conciliación nació
aquí y se reusó allá, y las piezas de interfaz (`.data-table`, `ConfirmDialog`,
`LedgerEntryList`, `utils/money.js`) nacieron allá y se adoptaron aquí. Hoy los
dos libros tienen las dos cosas — son los dos puntos tachados de arriba.

## Cuotas del club (equipo → jugadores)

El otro lado de la cobranza: la liga le cobra al equipo (sección anterior) y el
equipo le cobra a sus jugadores. Reemplaza el flujo real de un club amateur —
Excel del tesorero + capturas de SPEI sueltas en el grupo de WhatsApp — sin
pedirle cuenta a nadie de la familia.

### Modelo

Tabla **hermana** de `team_ledger_entries`, no la misma: allá `league_id` y
`team_id` son `NOT NULL`, sus índices están afinados para liga→equipo y
`billingReminders.js` la barre completa. La nota del README sobre "reusar el
modelo" siempre se refirió a la FORMA del libro, no a compartir filas.

- **`club_ledger_entries`** (`config/schema/05-billing.js`) — mismo libro append-only: un
  movimiento no se edita ni se borra; cancelar es `status='void'` en el original
  **más** una fila `adjustment` que revierte el monto (idempotente vía
  `reverses_entry_id`). El saldo nunca se guarda, se suma. Cuelga de
  `club_members` (`member_id`), no de `players`.
- **`club_members`** — **el padrón del club**, y la pieza que hace que todo esto
  funcione sin liga. Una fila por persona en un equipo, con **identidad propia**:
  su nombre (`display_name`, un solo campo y lo único obligatorio) y, opcionales,
  `birth_date` / `curp` / `photo_url` / `position` / `jersey_number`. Más su
  relación comercial con este club: su cuota (`monthly_amount`), su categoría
  interna (`group_label`), a quién se le cobra (`tutor_name` / `tutor_phone` /
  `tutor_email`), su situación (`activo` / `beca` / `baja`), el token de su estado
  de cuenta público (`share_token`) y cuándo se le recordó por última vez
  (`last_reminded_at`).
  **El CURP no se repite dentro de un padrón**: lo validan el alta, la edición
  y el importador, y detrás está `idx_club_members_team_curp`
  (`UNIQUE (team_id, UPPER(curp))`, sin contar vacíos), que es lo que de verdad
  lo garantiza. Hasta el 2026-12-06 solo lo revisaba el alta: la edición dejaba
  poner el CURP de otra persona y dos altas simultáneas entraban las dos (M2 de
  PD-27). Quien choca contra el índice recibe el mismo 409 que la validación,
  nunca un 500; el importador se salta a esa persona, que ya está.
  > Las tablas anteriores, `team_player_accounts` y `player_ledger_entries`, ya
  > no las crea ni las usa nadie. Se tiran con
  > `scripts/cleanup-legacy-club-padron.mjs` (simula por defecto).
- **`teams.brand_color`** y **`teams.player_billing_reminders_enabled`** —
  color de acento del panel (solo UI) e interruptor de recordatorios, equivalente
  a `leagues.billing_reminders_enabled`.

### El padrón del club NO es el roster de torneo

Esto se corrigió después de la primera versión y es la decisión más importante de
toda la sección. La V1 creaba las cuentas a partir de `player_team_memberships`
(el roster por rama). Eso ataba la contabilidad a que **la liga** inscribiera al
equipo en una rama, con dos consecuencias inaceptables: un equipo independiente
no podía cobrarle a nadie **nunca**, y uno con liga se quedaba esperando a que lo
inscribieran para poder registrar una mensualidad que ya estaba cobrando por
fuera. Se inhabilitaban funciones de un equipo por algo que no depende de él.

Son dos poblaciones distintas y ninguna manda sobre la otra:

| | Roster de torneo | Padrón del club |
|---|---|---|
| Tablas | `players` + `player_team_memberships` | `club_members` |
| Qué es | Quién puede jugar en qué rama de qué torneo | Quién entrena aquí y a quién le cobra el club |
| Quién lo arma | La liga, al inscribir al equipo | El club, siempre |
| Para qué sirve | Elegibilidad | Cobranza (y más adelante, asistencia a entrenamientos) |
| Sin liga | No existe | Existe igual |
| Agrupación | Rama y categoría de la liga | `group_label`, texto libre del club ("U17", "Femenil") |
| Nombre | `first_name` + `last_name`, los dos obligatorios | **Un solo `display_name`** |
| Ficha pública | Sí (`/jugador/:id`) | **Nunca** |

**Desde septiembre 2026 no comparten ni tabla.** Antes las dos vivían en
`players`, y aunque las filas ya eran independientes (importar copiaba, no
enlazaba), compartir tabla traía tres problemas concretos:

1. Nada en la fila decía a qué mundo pertenecía. La separación existía solo
   porque ninguna consulta los cruzaba — un acuerdo tácito, no una regla.
2. `GET /players/:id/card` es **público** y servía cualquier fila de `players`,
   así que los clientes del padrón —nombre, fecha de nacimiento, CURP y foto, en
   buena parte menores de edad— eran consultables adivinando un id.
3. `players.first_name`/`last_name` son `NOT NULL`, lo que le imponía al club una
   formalidad que no tiene: cuando registra a alguien puede conocerlo nada más
   por su apodo, y el tesorero tenía que inventarle un apellido para guardarlo.

Por eso el padrón tiene ahora su propia tabla y su propia forma. Lo obligatorio
de una persona aquí es **un solo campo**: `display_name`. "Juan Pérez", "El
Güero" y "Sofía (hija de Marta)" son todos nombres válidos. Fecha de nacimiento,
CURP y foto son opcionales de verdad.

**No se sincronizan.** Dar de alta a alguien en uno no lo da de alta en el otro,
y editar uno no toca al otro — ahora por construcción, no por convención:
`club_members` no tiene ninguna columna que apunte a `players`.

Lo único que los cruza es un botón opcional, **"Importar de un roster de
torneo"**: copia los nombres una vez para que un club que ya subió 40 jugadores
por la plantilla de Excel no los tenga que volver a teclear. **Copia texto, no
enlaza filas** — si la liga después da de baja a alguien de su roster, el club lo
sigue teniendo y cobrándole sin enterarse, y al revés también. Salta a quien ya
esté en el padrón (por CURP, si no por nombre completo), así que se puede correr
dos veces sin duplicar.

### Dos diferencias de fondo con el libro de la liga

**1. El papá escribe.** Reporta su pago con comprobante desde un link público,
sin cuenta y sin sesión — la mayoría de los jugadores no tiene usuario
(`players.user_id` es nullable y sigue sin existir un flujo para reclamarlo).
Ese pago nace en `status='pending'` y **no baja el saldo** hasta que el club lo
confirma. De ahí el `created_by_side='player'`.

Ojo con el orden de los `CASE` en `BALANCE_SUM_SQL`: `'pending'` se descarta
antes del caso general de `payment`, y ese caso general **no** filtra por status
a propósito. Un pago cancelado sigue sumando `+amount` porque su cancelación ya
metió un `adjustment` de signo contrario — si además se excluyera, el monto se
restaría dos veces. Por la misma razón, **rechazar un pago pendiente no genera
ajuste**: nunca entró al saldo, así que no hay nada que revertir.

**2. El aviso al papá lo dispara un humano.** El panel arma el mensaje de
WhatsApp (`wa.me/...`, sin API y sin costo) con nombre, monto, vencimiento y el
link del estado de cuenta; el tesorero lo manda y puede editarlo antes. La
plataforma solo registra cuándo (`last_reminded_at`), y la tabla muestra
"recordado hace 3 días". El número del tutor pasa por `numeroDeWhatsApp`, el
mismo de los contactos de una liga: diez dígitos son de México y llevan el 52, o
WhatsApp los lee como de otro país (PD-43, 2026-12-06). Un número incompleto abre
WhatsApp con el mensaje escrito para elegir a quién mandarlo, en vez de mandarlo a
un número que no existe.

### Endpoints — `routes/playerBilling.js` (`/api/player-billing`)

Todos los privados van con `teamClubRequired`, que deja pasar al club y no a su
liga: el padrón no se le muestra a la liga (regla 7). Hasta el 2026-09-20 iban con
`teamOwnerRequired`, que sí la dejaba pasar — ver más abajo.

| Método | Ruta | Para qué |
|---|---|---|
| GET | `/teams/:id/overview` | KPIs, padrón con saldo, pagos por confirmar, flujo mensual, lotes repetibles |
| GET | `/teams/:id/members` | Solo el padrón, sin saldos ni libros — lo que pide la sección Jugadores |
| POST | `/teams/:id/members` | Alta en el padrón del club (una fila en `club_members`: persona y ficha juntas) |
| PATCH | `/teams/:id/members/:memberId` | Edita persona **y** ficha de cobranza en una llamada |
| DELETE | `/teams/:id/members/:memberId` | Baja si ya tiene movimientos; borrado real solo si nunca tuvo (misma URL que el PATCH: lo distingue el método) |
| POST | `/teams/:id/members/import-roster` | Copia (una vez) de un roster de torneo |
| GET | `/teams/:id/members/:memberId/entries` | Libro de un miembro del padrón |
| POST | `/teams/:id/charges` | Cargos en bloque, monto por jugador — lo esporádico (uniforme, viaje, arbitraje) |
| POST | `/teams/:id/members/:memberId/payments` | Pago capturado por el club (nace confirmado) |
| POST | `/entries/:entryId/confirm` | Confirmar un pago reportado por el papá |
| POST | `/entries/:entryId/void` | Cancelar / rechazar |
| POST | `/teams/:id/members/:memberId/rotate-token` | Regenerar el link (si se filtró) |
| PATCH | `/teams/:id/settings` | Recordatorios y cobro automático (parcial: solo toca las claves que le llegan) |
| **GET** | **`/statement/:shareToken`** | **Público, sin sesión** |
| **POST** | **`/statement/:shareToken/report-payment`** | **Público** — un pendiente a la vez por jugador |
| **POST** | **`/statement/:shareToken/upload-proof`** | **Público** — subida del comprobante |

En los tres públicos el token **es** la credencial. La respuesta del estado de
cuenta se arma campo por campo en vez de devolver la fila: de ahí nunca debe
salir el teléfono del tutor, el id interno del jugador, ni rastro de ningún otro
jugador. Van con su propio limitador (`publicStatementLimiter` /
`reportPaymentLimiter` en `middleware/rateLimit.js`).

> **Nombres en la API.** El padrón son `members`, y cada uno trae su `id`
> —en el overview y en `/members`, igual que en el alta y la edición—; el
> nombre es un solo `display_name`. `member_id` es la columna de **un
> movimiento** que apunta a quién es: la llevan los pendientes, el libro y lo
> que se manda al crear cargos. Hasta el 2026-12-06 el overview llamaba
> `member_id` al id del padrón y el alta lo devolvía como `member.id`, así que
> el frontend leía uno u otro según de dónde viniera la fila (M3 de PD-27).
> `first_name` / `last_name` ya no existen en este router — ver "Fase B" más
> abajo. Lo que sigue diciendo "player" es el prefijo `/api/player-billing`, y
> ahí está dicho por qué.
>
> **Jugadores pide solo el padrón.** El panel del club tiene tres secciones que
> lo usan: Resumen y Finanzas necesitan saldos, KPIs y flujo, y piden el
> overview; Jugadores solo enseña quién está, y pide `/members`, que no suma
> ningún libro (M6 de PD-27, 2026-12-06).

El comprobante no puede pasar por `POST /api/upload` porque ese exige sesión; la
configuración de Cloudinary se sacó a **`utils/cloudinary.js`** en cuanto hubo un
segundo llamador, y el comprobante va a `lifa-app/comprobantes` sin el recorte
cuadrado de los logos (una captura de SPEI es alta y angosta, y a 800x800 el
monto queda ilegible). **Nota de privacidad**: la URL de Cloudinary es pública
para quien la tenga — mismo trato que `proof_url` en la cobranza liga→equipo.

### La mensualidad se genera sola (y por qué no se "repite")

La V1 tenía un botón **"Repetir el mes pasado"**: se elegía el lote de
septiembre y se volvía a crear con la fecha de octubre. Se retiró, y no por
sus dos bugs —que los tenía— sino porque el modelo estaba mal de origen: **si
una cuota ya está configurada como mensual, que alguien tenga que acordarse de
apretar un botón el día correcto de cada mes no es una función, es una tarea
pendiente que la plataforma le deja al tesorero.**

Ahora el club configura **una sola fecha** —el día en que se paga, típicamente
el 1 o el 15— y el cargo nace solo, cinco días antes, para cada miembro
`activo` con `monthly_amount > 0`, por el monto de su propia ficha.

**No existe el concepto de "vencimiento" aparte de la fecha de pago.** Es
deliberado y viene de cómo se cobra de verdad en un club: hay una fecha de
pago, del día siguiente en adelante *se debe*, y lo que no se pagó se acumula
con el mes que entra. Dos fechas para lo mismo ("se genera el 1 pero vence el
10") era precisión que nadie usaba.

Lo esporádico —uniforme, viaje, arbitraje, multa— se sigue cobrando a mano con
**Generar cargo**, que es justamente lo que no tiene fecha fija. Por eso el
formulario manual ya no ofrece la categoría `mensualidad`: el backend la sigue
aceptando porque el ciclo la escribe, pero ofrecerla en los dos lados era
invitar al doble cobro.

#### La idempotencia es de la base, no del código

Esto se llama desde **dos** lugares:

1. El cron, al final de `POST /api/notifications/trigger`.
2. **La carga del panel** (`GET /teams/:id/overview`), de forma perezosa.

Lo segundo no es redundancia por gusto: **el cron es externo al repositorio**.
No está en `.github/workflows/`, no hay `render.yaml`, no hay `node-cron`, y su
frecuencia no está documentada en ningún archivo del proyecto — vive en el
panel de un proveedor de fuera. Colgar de ahí la generación de dinero significa
que si ese cron se cae, el club **deja de facturar en silencio**. La vía
perezosa es lo que garantiza que el cargo exista aunque el cron lleve semanas
muerto.

Que se pueda llamar dos veces obliga a que llamarla dos veces sea inofensivo, y
eso **no se confía al código**: lo garantiza un índice único parcial.

- `club_ledger_entries.auto_cycle_key` — `'mensualidad:OCT-2026'` en lo que
  generó el ciclo, **NULL en todo lo que capturó un humano**.
- `idx_club_ledger_auto_cycle` — `UNIQUE (team_id, member_id, auto_cycle_key)
  WHERE auto_cycle_key IS NOT NULL`, más `ON CONFLICT DO NOTHING`.

Dos decisiones de la forma de ese índice que parecen detalle y no lo son:

1. **El predicado es inmutable.** Se filtra por `auto_cycle_key IS NOT NULL`, no
   por `status`. Así una fila nunca sale del índice, y **cancelar una
   mensualidad automática impide que se regenere**. Si se filtrara por status,
   el cargo cancelado saldría del índice y la siguiente corrida lo reviviría:
   el tesorero cancela octubre, abre el panel al día siguiente y reaparece. Para
   dinero, el humano le gana al robot.
2. **La columna nace NULL en toda la tabla**, así que el índice se crea sobre
   cero filas y **no puede fallar por duplicados históricos**. Importa porque
   el arranque sigue aunque falle una migración (ver "Cuando falla un paso del
   arranque"): el servidor quedaría cobrando sin el índice, y hasta PD-62 sin que
   apareciera en ningún log. Por si acaso, el generador **se niega a insertar**
   si el índice no existe, y `scripts/report-mensualidades-duplicadas.mjs` lo
   reporta.

Además hay una **guarda blanda** en el `WHERE`: el ciclo no cobra un mes que un
humano ya cobró a mano. Esa sí es heurística —compara por el mes de la fecha de
pago— y no puede ser un índice, porque un cargo manual no tiene identidad de
periodo confiable (`period_label` es texto libre y opcional).

#### Cuánto hacia atrás genera

Una corrida evalúa **mes−1, mes y mes+1**, y ese rango está codificado en la
forma de la consulta (`generate_series(-1, 1)`), no en una condición que se
pueda relajar por accidente: es **estructuralmente imposible** que una corrida
produzca una avalancha de meses.

- Recupera hasta un mes de cron caído. Si el cron murió en noviembre y alguien
  abre el panel en diciembre, se generan **noviembre y diciembre**. Si solo se
  generara diciembre, el club perdería un mes de ingreso sin enterarse, que es
  justo lo que esto vino a evitar.
- Si el cron estuvo muerto **más de dos meses** y nadie abrió el panel, ese mes
  se pierde y hay que capturarlo a mano. Es una pérdida acotada y preferible a
  la alternativa.
- `teams.monthly_charge_started_on` se sella al encender el interruptor y nunca
  se genera un periodo cuya fecha de pago sea anterior. Sin eso, un club que
  lleva un año en la app y lo enciende hoy recibiría doce meses de cargos
  inventados. Se vuelve a sellar en cada transición apagado → encendido.
- El día de cobro se limita a **1–28** (`CHECK`), lo que elimina de raíz el caso
  borde de febrero. "El último día del mes" no existe en esta versión.

#### Cambiar la cuota NO reescribe lo ya cobrado

Regla explícita, porque es la tentación obvia: `club_members.monthly_amount` es
**la configuración**; cada cargo guarda **su propio `amount`**. Si Juan pagaba
$1,000 en septiembre y en octubre sube a $1,200, septiembre se queda en $1,000
para siempre. El libro es append-only y un cargo pasado no se edita ni se
recalcula.

### Recordatorios

`utils/billingReminders.js` ahora exporta **dos** funciones, llamadas ambas en
el bloque **diario** de `POST /api/notifications/trigger` (ver "Cadencia del
cron"): la de siempre (liga→equipo) y `runPlayerBillingReminders`. Misma
cadencia (por vencer una vez a ≤3 días; vencido cada 3 días, hasta 4 veces) y
mismas banderas por fila.

La diferencia: el aviso va **agregado, uno por equipo y por corrida**
("3 jugadores tienen cuotas vencidas — $2,400 en total"), no uno por movimiento.
Un equipo de 40 jugadores generaría 40 avisos idénticos y volvería inservible la
bandeja; y quien lo lee es el tesorero, que necesita saber a quién perseguir
hoy, no el detalle fila por fila (ese ya está en el panel).

**El aviso nunca le llega al papá**: `notifications` le llega a una liga, a un
equipo o a una cuenta (`'user'`, desde el 2026-12-01: ver "Un mensaje de CFBAMX
a una persona"), y ni el jugador ni su familia tienen cuenta.
Tipos nuevos: `player_payment_reported`, `player_billing_due_soon`,
`player_billing_overdue`. Los tres piden `cuotas_club` para leerse — dueño,
administrador y tesorero del equipo, nunca el coach; ver "Notificaciones".

### Frontend — el panel de trabajo

`/panel/equipo/:id` pasó de 256 líneas de editor de perfil a un workspace. Una
sola página (`pages/TeamPanel.jsx`) resuelve el equipo y el permiso una vez y
monta la sección que pide la ruta, en vez de seis páginas repitiendo lo mismo.
`components/TeamWorkspace.jsx` pone el encabezado y la navegación.

| Ruta | Sección |
|---|---|
| `/panel/equipo/:id` | Resumen — KPIs, gráfica de cobranza, actividad reciente |
| `/panel/equipo/:id/finanzas` | **Cuotas** — bandeja de conciliación, tabla de jugadores, WhatsApp |
| `/panel/equipo/:id/jugadores` | **Padrón del club** (alta/baja) + rosters de torneo, separados |
| `/panel/equipo/:id/estado-de-cuenta` | Con la liga (solo lectura; conserva su URL de siempre) |
| `/panel/equipo/:id/perfil` | Perfil público + color del club |
| `/panel/equipo/:id/administradores` | `OrgAdminsPanel` |
| `/cuenta/:shareToken` | **Público, fuera de `ProtectedRoute`** — lo abre el papá |

`Dashboard.jsx` quedó en 22 líneas: ya solo sirve "Mi panel". `TeamStatementPanel.jsx`
se retiró — su contenido vive en `components/TeamLeagueStatementSection.jsx`.

La sección **Jugadores** muestra los dos padrones, uno debajo del otro y con los
nombres bien puestos, para que nadie los confunda: arriba el padrón del club (con
alta, edición y baja) y abajo los rosters de torneo. Los rosters de torneo
siguen usando el `BranchRosterModal` de siempre, con su plantilla de Excel — el
backend de roster no se tocó; solo se agregó
`GET /api/players/teams/:id/branches` para poder listarlos, porque hasta ahora la
única puerta de entrada al roster era el panel de la LIGA aunque
`branchTeamOwnerRequired` ya le diera acceso al equipo.

**"Por cobrar" dice cuánto es de bajas.** Una baja que se fue debiendo sigue
debiendo: su libro no se cierra y el KPI la sigue sumando, a propósito —sacarla
escondería dinero que el club sí puede cobrar, y decidir que esa deuda ya no
cuenta es del club, no de la plataforma (regla 10). Lo que faltaba era decirlo:
la baja sale en la tabla de Cuotas, en gris, pero en el KPI su deuda se sumaba
sin aviso a la del plantel activo, y en el Resumen ni siquiera hay tabla junto
a la cifra. Desde el 2026-12-06 el overview manda
`receivable_baja` y `receivable_baja_count`, y Resumen y Cuotas ponen debajo
del monto "incluye $900 de 1 baja" (`receivableBajaNote` en `utils/money.js`);
sin bajas que deban, no sale nada (M7 de PD-27).

### Los estilos, por partes

Hasta el 2026-12-31 `styles.css` tenía 7,344 líneas (`PD-28`). Ahora solo dice el
orden, y las reglas están en veinte archivos de `styles/`, uno por tema.

**Se cortó en tramos seguidos, sin mover una regla.** En CSS, entre dos reglas igual
de específicas gana la última: juntar por tema lo que estaba separado puede
descomponer una pantalla sin dar ningún error. Por eso `layout.css` va en medio y no
al principio. Cortado así, la hoja que se publica es la misma, byte por byte.

- **Un archivo nuevo va al final** de la lista de `styles.css`. Si nadie lo agrega, su
  pantalla sale sin estilos y sin error; lo cuida `tests/unit/estilos.test.mjs`.
- **Los paneles y las compras tienen su CSS junto a su componente**
  (`components/admin/admin.css` y los demás), que se descarga solo al abrirlos. Lo de
  `styles/` se descarga siempre: una pantalla que se rehaga puede llevarse el suyo
  igual, pero eso sí cambia el orden y hay que verla en el navegador.

### Pasada de estilo (lo que hacía falta para que se vea de herramienta de paga)

`styles.css` se detenía en color y tipografía. Se agregaron tokens de espaciado,
radio y sombra, una rampa de grises neutros y un azul informativo — los dos
acentos que había (`--flag` amarillo, `--field` verde) ya estaban ocupados
semánticamente por debe / a favor. El acento del workspace (`--accent`) lo pone
cada club con su `brand_color`, y `utils/color.js` calcula la luminancia para
decidir si el texto encima va negro o blanco.

Ese acento se aplica a `:root` con el hook `useAccentColor`, no al contenedor
del panel: los modales se montan con `createPortal` en `document.body` (ver
`Modal.jsx`), o sea fuera del árbol del workspace, así que puesto en el
contenedor los botones del modal salían amarillos aunque el club tuviera otro
color. Se restaura al desmontar. Por lo mismo, los formularios compartidos
(`ChargeForm`, `PaymentForm`, `RepeatChargeModal`, `BranchRosterModal`) usan
`btn-accent` en vez de `btn-flag`: así siguen al acento que esté activo, y en la
liga —que no tiene color propio— se siguen viendo amarillos como siempre.

Piezas nuevas con nombre, en vez de `style={{}}` repetido: `.data-table`
(encabezado pegajoso, cebra, dinero a la derecha con `tabular-nums`),
`.stat-strip`, `.ledger-row`, `.pending-tray`, `.empty-teach`, `.ws-*`. La clase
`billing-table` que no existía en ningún lado quedó reemplazada por `.data-table`,
que `BillingLeaguePanel` también puede adoptar.

Componentes compartidos nuevos: **`ConfirmDialog.jsx`** (adiós `window.confirm`
sobre movimientos contables — ahora muestra qué se cancela y pide el motivo, que
queda asentado en el libro), **`LedgerEntryList.jsx`** (la misma lista de
movimientos que estaba copiada dos veces en línea, ahora sirve a los tres
libros), **`MonthlyFlowChart.jsx`** (SVG a mano, sin librería, mismo criterio que
`UserGrowthChart` en `components/admin/AdminCharts.jsx`) y **`utils/money.js`** (el formateo de
pesos que estaba duplicado en cuatro archivos).

### Fase B — renombrar la superficie (HECHA)

**Qué era.** La fase A separó los datos —el padrón pasó a `club_members` y su
libro a `club_ledger_entries`, sin ninguna columna que apunte a `players`— pero
dejó intacto el contrato de la API a propósito: seguía respondiendo `player_id`,
`first_name` y `last_name`, estos dos partiendo el `display_name` por el primer
espacio. Así las dos suites e2e, que asumían ese contrato, pudieron hacer de
juez del refactor sin que hubiera que editarlas: **46 aserciones y 0 fallas
antes, 46 y 0 después**. La fase B era quitar esa compatibilidad, y sí exigía
editar las pruebas — por eso fue después y aparte.

**Qué quedó.** El nombre de un miembro del club es **un solo campo**,
`display_name`, de punta a punta: un club puede registrar a alguien como "El
Güero", o como "Chispa" a secas, que es lo que `players.last_name NOT NULL`
hacía imposible. El padrón dejó de llamarse "players" en la API.

| Antes | Ahora |
|---|---|
| `GET /teams/:id/players/:playerId/entries` | `GET /teams/:id/members/:memberId/entries` |
| `POST /teams/:id/players/:playerId/payments` | `POST /teams/:id/members/:memberId/payments` |
| `PATCH /teams/:id/accounts/:playerId` | `PATCH /teams/:id/members/:memberId` |
| `POST /teams/:id/accounts/:playerId/rotate-token` | `POST /teams/:id/members/:memberId/rotate-token` |
| `DELETE /teams/:id/members/:playerId` | `DELETE /teams/:id/members/:memberId` |
| `player_id` en las respuestas | `member_id` |
| `items: [{ player_id, amount }]` | `items: [{ member_id, amount }]` |
| `player_ids` al repetir un lote | `member_ids` |
| `{ players: [...] }` en el overview | `{ members: [...] }` |
| `{ player, account }` al dar de alta | `{ member }` |
| `{ account }` al editar | `{ member }` |
| `{ player: {...} }` en el estado de cuenta público | `{ member: {...} }` |
| `player_count` en `recent_batches` | `member_count` |

Editar y dar de baja quedaron en **la misma URL**, separadas por el método
(PATCH y DELETE), que es lo que siempre debieron ser: un solo recurso. Del
backend se fueron `nameCompatSql`, `splitDisplayName` y `memberAsPlayer`, y con
ellas el `split_part` que partía el nombre.

**Dos bugs de la fase A que salieron al hacerlo.** Ninguno lo cubrían las
suites, y los dos estaban en producción:

1. **El libro de un miembro leía la tabla equivocada.**
   `GET /teams/:id/players/:playerId/entries` hacía
   `SELECT ... FROM players WHERE id = ?` con un id de `club_members`. Son
   padrones distintos y sus ids no tienen nada que ver, así que el modal de
   movimientos salía con el nombre de **otra persona** —un jugador de roster de
   torneo cuyo id coincidiera— o vacío. Ahora lee `club_members`.
2. **Repetir un lote de cargos estaba roto al 100%.** La consulta hace
   `SELECT * FROM club_ledger_entries`, cuya columna es `member_id`, pero el
   código leía `r.player_id`. El `Map` quedaba con una sola clave `undefined` y
   el endpoint respondía **400 "Ningún jugador válido para repetir el cargo"
   siempre**, con lote válido y jugadores en plantel. El renombre lo arregló
   solo.

**Lo que NO se cambió, a propósito.** Todo esto sigue diciendo "player" porque
cambiarlo cuesta más que el renombre y no estaba en el alcance:

- **El prefijo `/api/player-billing`** y el archivo `routes/playerBilling.js`.
  Cambiar el prefijo movería los 18 endpoints del router de un golpe, incluidos
  los tres públicos del papá, en vez de los 5 que movió esta fase. Es la misma
  clase de cambio, más grande — ver la nota de despliegue de abajo.
- **`created_by_side = 'player'`** — es un valor del `CHECK` de
  `club_ledger_entries`. Vale la regla 6 de `CLAUDE.md`: se cambia en esquema,
  backend y frontend a la vez, o en ninguno. Se eligió ninguno.
- **`player_billing_reminders_enabled`** (columna de `teams`) y los tipos de
  notificación `player_payment_reported` / `player_billing_due_soon` /
  `player_billing_overdue`: son columnas y valores guardados, no superficie.
- **El alias `player_count` dentro de `utils/billingReminders.js`**, que no
  viaja por la API del padrón: solo arma el texto de un aviso.
- Todo lo del **roster de torneo** (`players`, `player_team_memberships`,
  `ptm.player_id`, `BranchRosterModal`, `MatchStatsModal`, `PlayerShareButton`,
  `PlayerCardPage`). Es el otro padrón y no se toca.

> ### Nota de despliegue: esta fase tuvo ventana de incompatibilidad
>
> **Se desplegó el 2026-09-17 aceptando la ventana** (salida 1 de las de abajo),
> porque no había usuarios a los que rompiera. Queda escrito porque el próximo
> renombre de superficie —empezando por el prefijo `/api/player-billing`— va a
> tener exactamente la misma, y esa vez puede no dar lo mismo.
>
> El frontend es un bundle
> estático en Vercel y el backend un proceso en Render: dos despliegues
> independientes que el mismo push a `main` dispara, pero que **no terminan al
> mismo tiempo** (Render, en plan gratuito, tarda más y además arranca en frío).
>
> Un renombre de ruta no se negocia: el backend nuevo sirve
> `/members/:memberId/entries` y **deja de servir** `/players/:playerId/entries`.
> No hay solapamiento. Durante la ventana entre un deploy y el otro, uno de los
> dos lados pide una ruta que el otro ya no conoce, y la respuesta es 404:
>
> - Si Vercel termina primero, el bundle nuevo pide `/members/…` al backend viejo.
> - Si Render termina primero, el bundle viejo pide `/players/…` al backend nuevo.
>
> Y lo que más alarga la ventana no es el deploy: **quien tenga la pestaña
> abierta sigue con el bundle viejo hasta que recargue.**
>
> Solo revienta la cobranza del club (el resto de la app no toca este router),
> son 404 y no escrituras malas —no se corrompe nada— y se arregla recargando.
> Pero es real y conviene que sea una decisión, no una sorpresa. Tres salidas:
>
> 1. **Desplegar y avisar.** Subirlo en horario de poco uso y pedir a los
>    tesoreros que recarguen. Es lo más barato y lo que corresponde al tamaño
>    de uso de hoy. **Es la que se usó.**
> 2. **Compatibilidad por un ciclo**, que es la técnica que usó la fase A:
>    registrar las rutas viejas como alias de las nuevas, devolver `member_id`
>    **y** `player_id`, aceptar `items` con cualquiera de los dos. Se despliega
>    eso, se deja correr unos días, y en un segundo despliegue se quitan los
>    alias. Ventana cero, al precio de volver a meter —y luego volver a sacar—
>    la compatibilidad que esta fase quitó.
> 3. **Desplegar backend y frontend juntos a mano**, sin esperar a que el push
>    los dispare por su cuenta. Reduce la ventana a minutos, pero no la cierra
>    para las pestañas ya abiertas.
>
> Esto **no** es privativo del prefijo `/api/player-billing`: aplica a todo
> renombre de superficie, incluidos los cinco endpoints que esta fase ya movió.

**Cómo se verificó.** Rama nueva en Neon (`fase-b-test`), backend en el 4100
contra ella, nunca contra producción:

- Las dos suites e2e, **antes y después**: 46 y 0 de partida; **47 y 0** al
  final. La de más es una aserción nueva de que un nombre de una sola palabra se
  guarda tal cual. La suite de liga no toca el padrón y quedó igual (21).
- Las unitarias: 81 frontend, 54 backend.
- Un smoke test de contrato (18 comprobaciones) que verifica que **cada clave
  que lee el frontend existe en la respuesta**. Hizo falta porque el build de
  Vite no puede ver esto: un `data.players` que ya no existe compila igual y
  revienta en el navegador. Cazó tres roturas de este refactor —
  `TeamOverviewSection` destructurando `data.players`, `RepeatPlayerChargeModal`
  leyendo `player_count`, y un `setModal({ player: p })` que se leía como
  `modal.member`.
- **En el navegador**, contra la rama: Resumen, Finanzas, Jugadores, el modal de
  movimientos, la ficha, el estado de cuenta público del papá, el alta de
  "Chispa" (una sola palabra) y repetir un lote — que es como se confirmó que el
  bug 2 estaba muerto y ahora revive los cargos del mes.

> **QA visual pendiente, preexistente — cerrado el 2026-12-06 (PD-24).** El modal
> de la ficha tenía scroll horizontal: las rejillas de "Categoría / Número /
> Posición" y de "Cuota / Situación" desbordaban (554px y 562px contra 407px
> disponibles; en un teléfono, también la de "Fecha / CURP"). Eran `1fr`, que no
> deja a un campo encogerse por debajo de su ancho natural. Ahora usan
> `.field-row` (y `.field-row--3` para las tres), que sí lo dejan y en el teléfono
> se apilan. Cuota y Situación van una debajo de la otra: cada situación lleva su
> explicación ("Becado — entra en los cargos con monto 0") y a media rejilla se
> cortaba. Medido de 320 a 1280 px: el modal ya no se desliza en ningún ancho.

### Fuera de esta versión

Pasarela de pago en línea — el esquema ya tiene las columnas (`provider`,
`provider_payment_id`, `fee_amount`) para que un pago de pasarela entre como un
movimiento más, pero no se construyó: en México estas cuotas ya son
transferencias SPEI, y resolver la **conciliación** valía más hoy que cobrar con
tarjeta. También fuera: CFDI/facturación, cuenta propia para el papá,
recordatorio automático por WhatsApp/correo (hoy el disparo es humano, con el
mensaje ya armado), inscripciones en línea, convocatorias, y el bloque de
"oportunidades para el club" (proveedores) — ese último no se construye hasta
que haya oferta real registrada, porque con espacios vacíos se lee como
publicidad y abarata justo la pantalla que se quería ver seria.

## Roles y fronteras de información

**Decidido el 2026-09-19 y construido el 2026-09-20.** Los cinco pasos están
hechos y el modelo corre de punta a punta; lo que quedó abierto —y lo que
deliberadamente no se construyó— está en "Cómo está hoy, y qué falta" al final
de esta sección. Lo de aquí en adelante es el modelo completo, y se deja
escrito porque sigue siendo el porqué de cada guarda, no un plan pendiente.

Lo que resuelve: "administrar una organización" era una sola cosa —se podía
todo o no se podía nada— y eso dejó de alcanzar el día que hubo dos libros de
dinero y un padrón con CURP de menores. Son dos preguntas distintas y se
responden por separado: **qué información pertenece a quién**, y **qué puede
hacer cada persona dentro de una organización**.

### Las fronteras

Cada dato pertenece a exactamente un dominio, y el dominio decide quién lo ve.
Fueron tres hasta el 2026-10-08, cuando llegó el playbook.

| Dominio | Qué incluye | Quién lo ve |
|---|---|---|
| **Torneo** | Calendario, partidos, marcadores, posiciones, transmisiones y el roster (`players` + `player_team_memberships`) | Liga y equipo. En público el roster va **recortado** — ver "Qué se publica de un roster" |
| **Cuenta equipo ↔ liga** | `team_ledger_entries`: lo que la liga le cobra al equipo y lo que el equipo reporta | Los dos, cada quien su lado. Es compartida por definición |
| **Club privado** | `club_members` (CURP, nacimiento, foto, tutor, `share_token`) y `club_ledger_entries` | **Solo el equipo. La liga nunca, en ningún estado** |
| **Playbook** | `team_playbook_images`: las jugadas del equipo | **Solo su cuerpo técnico** (dueño, administrador y coach). La liga nunca — ver "Playbook del equipo" |

La regla de una línea: **la liga ve competencia y lo que el equipo le debe; no
ve gente, dinero ni jugadas de adentro del club.**

Por qué el roster sí y el padrón no, si los dos guardan fecha de nacimiento y
CURP de menores: no es el dato, es el propósito. La liga necesita la edad para
validar que un jugador puede competir en su categoría, y el equipo se la
entrega **al inscribirse en la rama** — esa inscripción *es* el consentimiento,
y por eso no hace falta un paso aparte de "compartir roster". Nada de eso pide
saber cuánto paga de mensualidad, quién es su tutor, ni cuál es el link de su
estado de cuenta.

> Extiende la tabla "El padrón del club NO es el roster de torneo" de la
> sección anterior: ahí se separaron las dos poblaciones, aquí se dice quién
> puede mirar cada una.

### Qué se publica de un roster, y qué no

Decidido el 2026-09-19. Es la regla 7 de `CLAUDE.md`, y aquí está su porqué.

El roster es el único dato de una persona que este proyecto publica, así que
tiene tres niveles y no dos:

| Nivel | Qué se ve | Quién |
|---|---|---|
| **Público** | Nombre, número y posición. La foto **solo** si la liga la permitió en esa categoría **y** el equipo no la vetó en ese roster | Cualquiera |
| **Completo** | Todo lo anterior más `curp` y `birth_date` | La liga, y el equipo que lo tiene o lo tuvo en su roster |
| **Nunca** | El padrón del club (`club_members`) | Nadie fuera del equipo — la liga tampoco |

Nombre, número y posición es lo que trae un programa de mano impreso: alcanza
para seguir una competencia y no sirve para nada más. La transparencia que pide
un torneo se cubre entera con eso.

**La foto nace apagada.** Es el dato más expuesto de los cuatro por mucho — el
nombre y el número identifican a alguien dentro de una cancha, una cara lo
identifica en la calle — y no se queda en la página: `playerShareCard.js` la
mete en una **imagen generada para compartir en redes**. El default es la
decisión real, porque es lo que va a quedar en la mayoría de los equipos.

**Corregido el 2026-09-20**, al construirlo: aquí decía que el interruptor era
uno solo y lo prendía el equipo. Son **dos**, y la asimetría entre ellos es lo
que hace que el modelo funcione. La liga la permite o no **en la categoría**
(`categories.roster_photos`), y encima de ese techo el equipo puede **apagar**
la suya en ese roster (`branch_teams.show_photos`, una fila por rama + equipo)
pero nunca encenderla. El consentimiento de las familias lo tiene el club, así
que el veto es suyo; el techo es de la liga, para que pueda publicar un
programa de mano sin perseguir a veinte equipos. Ver "Roster público y pase de
lista".

**La edad se filtra igual, y no tiene arreglo.** Un roster de "Infantil 2012"
dice el año de nacimiento de todos aunque `birth_date` no salga. Es inseparable
de competir por edades; se anota para no prometer lo que no se cumple.

**El equipo anterior no pierde el acceso.** Un roster es el registro histórico
del equipo que lo armó, y un equipo tiene derecho a consultar el suyo de hace
veinte años. La tarjeta de un jugador es un dato dentro de ese registro, no una
entidad con vida propia que haya que ir borrando de los archivos ajenos.

**La tarjeta es la de un renglón de un roster, no un perfil.** Describe **esa**
participación, y la temporada siguiente su equipo captura un renglón nuevo, con
su propia tarjeta. Por eso la tarjeta pública **no** lleva el historial de
equipos, y no va a haber una "tarjeta histórica" que los junte: en CFBAMX no hay
perfil por jugador (decidido el 2026-12-29, ver "Un roster es un documento, no un
perfil"). Que alguien cambie de equipo se nota porque deja de aparecer
en un roster y aparece en otro; en el fútbol americano de México no hay
coordinación entre instituciones que verifique perfiles en internet, así que
publicar la trayectoria no resuelve nada y sí expone de más.

> **El interruptor de la foto se construyó el 2026-09-20** y con él nació el
> techo de la categoría, que esta tabla todavía no contaba: la foto sale solo
> si `categories.roster_photos` **y** `COALESCE(branch_teams.show_photos, TRUE)`
> están de acuerdo. Ver "Roster público y pase de lista", que es donde vive el
> modelo completo.
>
> **La trayectoria salió de la tarjeta el 2026-10-17** (`PD-05`).
> `GET /players/:id/card` ya no responde `trajectory` sino `team`: el equipo
> con el que juega **hoy** —su membresía activa más reciente— o `null` si se le
> dio de baja de su último roster. De la base sale una sola fila, no el
> historial: lo que el backend no manda no se puede pintar ni meter en la
> imagen para compartir. Quien ya no está en ningún roster conserva su
> tarjeta, pero sin equipo: el equipo del que salió no es con quién juega hoy.
> El 404 de quien nunca estuvo en un roster de torneo sigue igual.
>
> Las **estadísticas acumuladas** de esa misma tarjeta suman los partidos de ese
> renglón. Como cada roster nuevo captura renglones nuevos, son las de su
> temporada; solo juntarían dos si alguien reusara la misma rama de un año al
> otro.
>
> **La tarjeta sigue al roster desde el 2026-12-02** (`PD-37`). Hasta ese día
> no miraba `roster_public`: un jugador de una categoría con el roster privado
> —como nacen todas— tenía su tarjeta pública igual, con nombre, número,
> posición y equipo, y como los ids son consecutivos, recorrerlos armaba el
> roster de cualquier equipo. Era justo lo que el panel le promete a la liga que
> no pasa ("nada de lo que captures aquí sale en público"). El censo de solo
> lectura de ese día encontró en producción una sola tarjeta así, de ONEFA.
> Decidido con Alfredo, en tres partes:
>
> - **En público, la tarjeta existe solo si su roster es público**: la categoría
>   publica su roster y la liga está publicada, las dos preguntas del roster
>   público del partido. Si no, 404, con la misma respuesta que a quien nunca
>   estuvo en un roster: desde afuera no se distingue "es privada" de "no existe".
> - **Cuenta el roster en el que juega hoy**, porque la tarjeta es de la temporada
>   que está jugando: si está en varios, **todos** tienen que ser públicos —un
>   veto que se salta entrando por otra rama no es un veto, igual que con la
>   foto—, y a quien ya no juega en ninguno lo decide el último que tuvo, que es
>   la membresía que la tarjeta lee. Una membresía sin rama (anterior a
>   `branch_id`) no tiene categoría que la publique: falla cerrado. La regla vive
>   pura en `tarjetaEsPublica()` (`utils/rosterVisibility.js`).
> - **La sigue viendo, con su sesión, quien ve ese roster en su panel**: la liga
>   (`estructura`) y el equipo que lo tiene o lo tuvo (`roster`), con los mismos
>   respaldos por `owner_user_id` que `branchTeamOwnerRequired`, y el admin de la
>   plataforma. Es lo que deja vivo el enlace del nombre de cada jugador en el
>   panel del roster: quien lo ve ahí es justo quien puede abrirla. A esa persona
>   la tarjeta le dice que no es pública y **no le ofrece la imagen para
>   compartir**: la imagen sale de la tarjeta, y si la tarjeta no se ve en
>   público, su imagen tampoco debe circular. Por eso la respuesta trae
>   `is_public`, que el frontend lee y no recalcula.

### Administrarse solo y participar son dos preguntas distintas

**Corregido el 2026-09-20.** Este modelo tenía las dos pegadas y de ahí salían
casi todas sus contradicciones. Hay que leerlas por separado o nada cuadra:

| La pregunta | Dónde vive | Quién la contesta |
|---|---|---|
| **¿El equipo se administra solo?** | `organization_members` de la organización del equipo | La liga, **una sola vez**, al entregarle el perfil. De ahí en adelante, sus dueños |
| **¿El equipo participa en esta liga?** | `league_teams` (la liga) y `branch_teams` (una fila por rama) | La liga lo invita y el equipo acepta; de ahí en adelante la liga lo inscribe o lo saca de sus ramas, sin que eso toque nada de lo anterior |

Una liga se registra, **crea sus equipos para poder subir el calendario**, y
después le entrega ese perfil a cada equipo para que use la herramienta. Al
entregarlo **se sale de la administración de ese equipo**: no queda como
administrador, no lo puede volver a tomar. Lo que no cambia es que el equipo
sigue jugando su torneo exactamente igual.

Al revés también: una liga que saca a un equipo de su torneo no le está
quitando su padrón, ni su perfil, ni su cuenta. El equipo deja de aparecer en
la lista de equipos de esa liga y **sigue apareciendo donde está mencionado en
el calendario**, porque un partido que ya se jugó no se deshace.

De ahí sale lo que viene después: **un equipo puede participar en torneos de
varias ligas a la vez**, y ninguna de ellas ve su información privada ni tiene
poder sobre su acceso. Desde el 2026-12-29 es así de punta a punta: cómo entra a
otra liga, y qué puede cada quien, está en "Un equipo vive en varias ligas".

> **"Revocado" era un mal nombre y una función equivocada**, y ya no existe.
> Era el mismo botón contestando las dos preguntas: le quitaba al equipo su
> administración *y* dejaba a la liga volver a repartirla. Ahí vivía la puerta
> trasera de este modelo —revocar, invitar de nuevo, reclamarlo uno mismo, y el
> padrón del club quedaba del lado de la liga— y no había forma de cerrarla sin
> separar los conceptos, porque el ciclo de vida se contradecía a sí mismo:
> exigía que la liga no pudiera invitar a un equipo entregado *y* que pudiera
> volver a entregar uno revocado. Lo único que quedó es cancelar un link que
> **todavía nadie reclamó**, que no le quita el acceso a nadie porque nadie lo
> tiene.

### El ciclo de vida de un equipo

Son dos estados, no tres, y solo se avanza:

| Estado | La liga puede | El equipo puede |
|---|---|---|
| **Registrado, sin entregar** | La que lo creó: perfil, roster, calendario y cobranza liga→equipo. Contestar por él si otra liga lo invita. Entregarlo, y cancelar esa entrega mientras nadie la reclame. **Eliminarlo**, si no juega en otra | Nada todavía: su organización existe, pero está vacía |
| **Entregado** | Roster de sus ramas, cuenta liga↔equipo y calendario, y sacarlo de la liga. **No** perfil, **no** padrón, **no** cuotas, **no** invitar, **no** volver a entregarlo, **no** eliminarlo | Todo lo suyo, incluido repartir su propio acceso y aceptar o no a otra liga |

#### Quién puede eliminar un equipo, y por qué ese candado y no otro

**Decidido el 2026-09-21.** El candado no es "¿ya tiene movimientos?" sino
**"¿lo administra alguien más?"**. Es la misma pregunta que ya contesta
`orgTieneMiembros()` — la del renglón de arriba —, no una nueva.

La razón es de daño, no de contabilidad. Mientras el equipo es solo de la liga,
borrarlo destruye su cuenta liga↔equipo, pero **esa cuenta es de la liga**: el
único historial que se pierde es el suyo, y nadie más tiene nada ahí que
perder. Es su equipo, su libro y su decisión (desde el 2026-12-29, siempre que no
juegue ya en otra liga: ver "Eliminar un equipo que ya juega en otra liga"). En
cuanto hay otra persona
administrando, lo que cuelga del equipo dejó de ser de la liga — el padrón del
club, las cuotas de las familias, el acceso de sus dueños — y entonces ninguna
liga puede borrarlo, tenga o no movimientos. (Desde el 2026-12-29 la liga recibe
403, como en su perfil: sobre un equipo entregado ya no tiene permisos. El 409 es
para el dueño del equipo y para el admin de CFBAMX.)

Por eso el candado por movimientos habría sido peor: le prohibiría a la liga
deshacer un equipo que ella misma creó por error y al que ya le cargó algo, que
es justo el caso donde solo se daña a sí misma.

**El candado no se puede deshacer desde la app.** Una organización que ya tiene
miembros no puede volver a quedar vacía:
`DELETE /organizations/:id/members/:userId` rechaza quitar al último miembro
(400) y rechaza quitar a un `owner` sin ceder antes el puesto (409). Así que
"entregado" es de ida, y el candado también — sin guardar ningún estado nuevo.

> **La única puerta que queda abierta es `DELETE /admin/users/:id`.**
> `organization_members.user_id` es `ON DELETE CASCADE`, así que borrar una
> cuenta desde `/admin` vacía su organización por detrás, saltándose los dos
> candados de arriba — y el equipo vuelve a ser borrable por su liga. Solo el
> admin de la plataforma puede provocarlo. No se cerró con código porque borrar
> una cuenta ya es de por sí una operación de último recurso; queda escrito para
> que no se descubra tarde.

**Eliminar no es sacar de un torneo.** Son botones distintos, y cuál hace qué
está en "Sacar a un equipo: dos botones que no hacen lo mismo".

Su participación en los torneos de la liga no es una columna de esta tabla: no
depende del estado, y se mueve por su cuenta.

Tres consecuencias que no son obvias:

- **Las cuotas del club nacen apagadas.** Mientras el equipo no se administre
  solo, `/api/player-billing` responde 409 en vez de dejar capturar un padrón.
  No es una limitación que sobre: es lo que garantiza que la liga nunca llegue
  a ver uno, porque antes de la entrega no existe ninguno. El efecto de lado es
  bueno — el club se da de alta solo, que es justo el enganche de esta función.
- **Entregado es entregado.** Una vez reclamado el equipo, la liga no puede
  invitar a nadie más ni volver a generar la entrega: solo sus dueños reparten
  su acceso. Es lo que cierra la puerta trasera, y ahora sí cierra, porque ya no
  hay un "revocado" que la vuelva a abrir por el otro lado.
- **La entrega no crea la organización del equipo, la puebla.** Ya existe: una
  migración de `config/schema/` le crea una org `team-<id>` a todo equipo que no la
  tenga, en cada arranque. Lo que le falta a un equipo sin entregar no es la
  organización, son los miembros. Desde el paso 4 reclamar la entrega da de alta
  al representante como `owner`, y esa fila es **lo único** que responde "¿se
  administra solo?" — una sola pregunta, en `orgTieneMiembros()`, para que no
  haya dos respuestas distintas conviviendo.

### Sacar a un equipo: dos botones que no hacen lo mismo

**Escrito el 2026-09-21**, porque los dos existían desde antes y nada decía en
qué se diferencian. Sacar a un equipo de algo son **tres** acciones distintas, y
confundirlas es lo que hacía parecer que la plataforma decidía cosas que no le
tocan:

| Acción | Qué fila borra | Qué se ve |
|---|---|---|
| **Sacar de la liga** — `DELETE /leagues/:leagueId/roster/:teamId` | `league_teams` | Desaparece del directorio de Equipos de la liga y ya no se le cobra. **No toca la tabla de posiciones**. Tiene botón desde el 2026-12-29: la ruta existía sin ninguna pantalla |
| **Sacar del torneo** — `DELETE /manage/branches/:branchId/teams/:teamId` | `branch_teams` | Desaparece de la tabla de posiciones de esa rama, y sus partidos dejan de contarle a nadie |
| **Eliminar el equipo** — `DELETE /manage/teams/:id` | `teams` | Deja de existir. Solo mientras nadie más lo administre (arriba) |

Las dos primeras **no borran la fila de `teams`**, y de ahí sale todo lo demás:
el logo, el nombre y los datos del equipo siguen vivos, así que **los partidos
que ya jugó se siguen viendo igual** — con su escudo, en el calendario de
siempre, sin que nada indique que se fue. Un partido que ya se jugó no se
deshace. La primera además ni siquiera lo saca de las ramas donde esté inscrito:
son decisiones separadas, y la liga las toma por separado.

#### Sacarlo del torneo también le borra el récord a los demás

No es un efecto colateral, es la regla, y está en `computeStandings()`
(`utils/standings.js`):

```js
const usable = matches.filter((m) =>
  countsForStandings(m)
  && eligible.has(m.home_team_id) && eligible.has(m.away_team_id)
  && (inTable.has(m.home_team_id) || inTable.has(m.away_team_id)));
```

Un partido solo cuenta **si los dos equipos están inscritos en la rama**
(`eligible` sale de `branch_teams`, en `utils/branchStandings.js`). Saca a uno
de la rama y sus partidos dejan de existir para el récord de todo el mundo:
quien le ganó pierde esa victoria, quien le perdió se quita esa derrota. Es la
misma regla que evita que un amistoso contra un invitado de fuera ensucie
récords ajenos. Hasta el 2026-10-25 la condición era "los dos están **en la
tabla**", y eso dejaba fuera de la tabla de un grupo los juegos contra otros
grupos — ver "El récord es el de toda la temporada, en cualquier tabla".

#### Y eso es justo el interruptor que la liga necesita

Cuando un equipo abandona a media temporada, cada liga lo resuelve distinto, y
esto es de la regla 10 de `CLAUDE.md`: la plataforma no decide, registra. Las
dos políticas reales ya son expresables sin construir nada:

| Lo que decide la liga | Qué hace | Resultado |
|---|---|---|
| "Se queda en la tabla y sus partidos se dan por perdidos" | No lo saca de la rama, y captura esos marcadores | Sigue en la tabla con su récord. Los demás conservan lo que le ganaron |
| "Se sale de la tabla, como si no hubiera jugado" | Lo saca de la rama | Desaparece, y sus partidos no le cuentan a nadie |

Se resuelve al leer (regla 4): no se reescribe ninguna fila y la tabla se
recalcula sola. Y se decide **rama por rama**, que es la granularidad correcta —
una liga puede querer sacarlo de una categoría y dejarlo en otra.

> **No existe "perdido por default".** `countsForStandings()` exige marcador
> capturado de verdad, así que la primera política se ejerce tecleando el
> marcador (`0-20`, o lo que la liga decida) y el partido queda idéntico a uno
> jugado. Se pierde la distinción entre "perdió 0-20" y "no se presentó". Es
> chico, nadie lo ha pedido, y está anotado aquí y no en "Pendientes abiertos"
> porque no bloquea nada.

### Los roles

Una liga y un equipo no necesitan los mismos roles, así que no comparten
catálogo. Los dos tienen dueño y administrador; de ahí para abajo, cada uno
tiene los suyos.

**Liga**

| Rol | Valor | Alcance |
|---|---|---|
| **Dueño** | `owner` | Todo. Invita y quita a cualquiera, incluidos otros dueños. Entrega equipos. Varios a la vez |
| **Administrador** | `admin` | Todo lo operativo: estructura, equipos, partidos, sedes, transmisiones y cobranza. No invita ni quita dueños |
| **Tesorero de liga** | `treasurer` | Solo cobranza liga→equipos: cargos, confirmar y rechazar pagos, ajustes y configuración. Nada de estructura, partidos ni rosters |
| **Editor de partidos (Visor)** | `editor` | Solo partidos que ya existen, en toda la liga: marcador, estado, fecha, hora, sede y links. No los crea ni los borra. Nada de rosters ni de dinero |

**El visor trabaja desde la página de cada partido** (decidido por Alfredo el
2026-10-19; cierra `PD-39`). Es quien anota los marcadores y las estadísticas
de una liga, y hasta ese día no tenía cómo hacer lo primero: el servidor lo
dejaba guardar un marcador, pero las tres pantallas que editan un partido
cargaban antes la estructura de la liga, que pide `estructura`, y le
contestaban "No tienes permiso sobre esta liga". Quedó así:

- **"✎ Editar partido"** le abre la misma ventana que al dueño, con solo sus
  campos: marcador, estado, fecha, hora, sede y links. Lo que define al
  partido —equipos, categoría, rama, jornada, grupo, conferencia, fase y
  publicarlo— es de `partidos`, que tienen el dueño y el administrador.
  **El servidor también lo frena**: hasta ese día `PUT /manage/matches/:id` le
  dejaba cambiar cualquier campo a quien tuviera `marcadores`. Lo que sí puede
  está en `CAMPOS_DE_MARCADORES` (`utils/orgRoles.js`), una lista de lo
  permitido y no de lo prohibido: un campo nuevo en esa ruta nace cerrado para
  el visor. Las sedes las lee con su mismo permiso
  (`GET /manage/matches/:id/venues`), no con la estructura de la liga.
- **"Estadísticas"** le abre la captura por jugada, que ya le funcionaba, y
  ahora también los totales a mano (ver "Estadísticas por jugada").
- **Su panel de la liga** ya no le contesta con el error: le dice que lo suyo
  está en la página de cada partido —adonde lo llevan también los avisos de
  "Falta capturar un marcador"— y le da el calendario de la liga. Al tesorero
  de liga, que tampoco administra la estructura, le dice que lo suyo es la
  cobranza.

La página del partido le enseña "Editar partido" a quien tiene `marcadores`
—dueño, administrador y visor— y no al tesorero, que antes lo veía y solo le
abría el error de permiso.

**Equipo**

| Rol | Valor | Alcance |
|---|---|---|
| **Dueño** | `owner` | Todo, incluidas las dos cuentas y el padrón. Invita a cualquiera, incluidos otros dueños. Varios a la vez |
| **Administrador** | `admin` | Todo menos invitar o quitar dueños |
| **Tesorero** | `treasurer` | Padrón del club, cuotas, y la cuenta con la liga. Nada de perfil ni de roster |
| **Editor de roster** | `roster_editor` | Roster de torneo: alta, baja, plantilla de Excel, foto, número y posición. Nada de padrón ni de dinero |
| **Coach** | `coach` | El playbook del equipo (desde el 2026-10-08, ver "Playbook del equipo"). Lo demás en solo lectura: perfil, calendario y roster. Sin padrón ni contabilidad |

**Que un equipo juegue en una liga lo deciden el dueño y el administrador de cada
lado** (`participacion`, 2026-12-29): los de la liga lo invitan y los del equipo
aceptan o no. Es el único permiso que se reparte igual en los dos, y va aparte de
`estructura` y de `perfil` porque no es ninguna de las dos cosas. Ver "Un equipo
vive en varias ligas".

**Medio, tienda, clínica y marca** se quedan con `owner` y `admin`: no manejan
dinero ni datos de menores en la plataforma, y no hay para qué inventarles
roles que nadie pidió.

El `CHECK` de `organization_members.role` pasa a la unión de los seis valores,
pero **cuáles son válidos depende del tipo de organización**, y eso se valida
al invitar, no en el esquema: un `coach` no significa nada en una liga, y un
visor no significa nada en un equipo.

Dos decisiones sobre los valores guardados:

- **El visor reusa `'editor'`**, que ya estaba en el `CHECK` desde que se creó
  `organization_members` y que **ninguna fila usa** — nunca hubo endpoint ni
  pantalla que lo produjera. Por eso no lleva migración de datos ni ventana de
  incompatibilidad al desplegar, que es justo el costo que sí tiene renombrar
  `/api/player-billing` (ver "Pendientes abiertos"). En pantalla nunca se lee
  "editor" a secas: es **"Editor de partidos (Visor)"**, porque *visor* es como
  se le dice en la cancha a quien toma los marcadores y le da validez al
  partido. Hacia allá es donde va a crecer ese rol.
- **Varios dueños a la vez, todos iguales**, en cualquier tipo de organización.
  El caso que lo pidió es el equipo que lleva una familia: describirlo como un
  dueño y dos administradores dice algo que no es. La única regla es que no
  puede quedar en cero. Con eso se va `transfer-owner`: sin dueño principal no
  hay puesto que ceder — se nombra a otro dueño y quien quiera se retira. Así
  funciona desde el 2026-12-30; hasta ese día el código pedía ceder el puesto.
  Ver "Salir de una organización".

### Dos links distintos: la entrega y la invitación con rol

**Decidido y construido el 2026-09-23.** Cerró `PD-08`, `PD-30` y `PD-31`; lo
que cambió y cómo se comprobó está en el CHANGELOG.

Hay dos tipos de link. Comparten tabla (`invites`) y pantalla de llegada
(`/invitaciones/:token`), y hasta aquí se parecían lo suficiente como para
confundirse: los dos borraban el link anterior al generar otro, ninguno
caducaba, y ninguno tenía una lista donde verlos. Aquí se separan del todo.
Cada regla dice a cuál de los dos aplica, y la única que funciona distinto es
la entrega.

| | **Entrega de perfil** (`type = 'team'`) | **Invitación con rol** (`type = 'org_admin'`) |
|-|-|-|
| Para qué | Darle un equipo a su primer dueño. La liga se sale de su administración | Sumar a una persona más a una liga o a un equipo que ya tiene dueño |
| Quién la genera | La liga que registró el equipo (`entregar_equipos`) | Dueños y administradores de esa organización |
| Con qué rol entra | Siempre dueño | El que se eligió al generarla |
| Cuántas vivas a la vez | **Una.** Generar otra cancela la anterior | **Las que hagan falta.** Generar otra no toca a las demás |
| Reabrir el modal | Muestra la que ya existe | Deja generar otra |
| Para quién | No lleva nota: hay un solo destinatario | Nota opcional |
| Dónde se cancela | "Cancelar entrega", en la fila del equipo | En la lista de pendientes del panel de miembros |
| Quién la puede usar | Cualquiera con el link, mientras el equipo no tenga miembros | Solo alguien que todavía no es miembro |
| Después de usarla | **La opción desaparece**: la liga ya no puede entregar, ni cancelar, ni eliminar el equipo | Nada cambia: se pueden seguir generando |
| Caducidad | 7 días | 7 días |

#### La entrega: una sola, y una sola vez en la vida del equipo

Es el link más privado que existe en la plataforma: es **el primer acceso** a un
equipo. Antes de usarlo, el equipo no tiene miembros y lo administra su liga;
después, solo sus dueños reparten el acceso, y la liga ya no entra al padrón
del club (ver "Administrarse solo y participar son dos preguntas distintas").
Por eso es el único link del que puede haber uno solo.

- **Generar otro cancela el anterior.** Es lo que ya hace
  `POST /invites/teams/:teamId`, y se queda. Lo que cambió es `PD-30`: abrir
  "Entregar perfil" ya no genera un link al montarse, sino que **muestra el que
  ya existe** (`GET /invites/teams/:teamId`). "Generar otro" es un botón aparte
  que avisa que el anterior deja de servir. Hasta aquí, volver a abrir el modal
  para copiar el link mataba en silencio el que ya estaba en el WhatsApp de
  alguien.
- **Una vez usado, las tres opciones desaparecen** de la fila del equipo en el
  panel de la liga: "Entregar perfil", "Cancelar entrega" y "Eliminar equipo"
  (desde el 2026-11-07 van en el menú "⋯" de su fila, en Equipos). Las dos
  primeras ya se escondían. Eliminar seguía apareciendo aunque el backend
  conteste 409, y ofrecerlo es prometer algo que no se puede (ver "Quién puede
  eliminar un equipo").
- **Al reclamarla se revisa si el equipo ya tiene miembros, y si sí, 409.**
  Hoy el claim de tipo `team` escribe el dueño sin preguntar. Con un solo link
  vivo no se nota, pero un doble clic ya deja dos (se vio en desarrollo), y el
  segundo metía como dueño a quien lo tuviera **después** de la entrega. Si lo
  tiene la liga, esa es la puerta trasera al padrón que "entregado es entregado"
  vino a cerrar. Con este candado, el primero entrega el equipo y el segundo ya
  no sirve.
- **Se cancela sola si quitan de la liga a quien la pudo copiar**, un dueño o un
  administrador, y la ventana dice de qué equipos (ver "Salir de una organización").
- **Antes de la entrega no hay invitaciones con rol a ese equipo.**
  `POST /invites/organizations/:id/admins` sobre la organización de un equipo
  sin miembros contesta 409 ("primero se entrega el perfil"). Ninguna liga llega
  hoy ahí (`organizationAdminRequired` no la deja entrar a la organización del
  equipo), pero el admin de la plataforma sí. Un coach que entrara por esa vía
  haría que `orgTieneMiembros()` diera el equipo por entregado sin que tenga
  dueño: la liga lo perdería y nadie adentro podría repartir su acceso. Con este
  candado, la primera persona de un equipo entra **siempre** por la entrega: por
  su link o, desde el 2026-11-26, desde el Panel Admin, que solo la da como
  dueño (ver "Sin link: el Panel Admin agrega a una cuenta que ya existe").

Ese último candado es también lo que mantiene de acuerdo a la pantalla y al
backend. La fila de la liga decide "entregado" leyendo `owner_user_id`, y el
backend lo decide con `orgTieneMiembros()`. Las dos coinciden porque la entrega
—la del link y la del Panel Admin— escribe las dos cosas en una sola sentencia y
es la única forma de poblar un equipo vacío, y porque desde el 2026-11-26 un
equipo entregado ya no se puede vaciar: no se borra la cuenta de su único dueño,
y si se borra la del principal, el puesto pasa a otro dueño (ver "Borrar una
cuenta no vacía un equipo").

#### La invitación con rol: las que hagan falta

Es para sumar gente a una organización que ya tiene dueño: los veinte
entrenadores de un equipo grande, el tesorero, el visor de una liga.

1. **Un link, una persona.** Generar otro del mismo rol ya no toca a los
   anteriores. Para veinte coaches se generan veinte links, uno tras otro, con
   "Generar otro" y sin cerrar el modal. Hasta aquí había uno vigente *por rol*
   (el paso 4 del plan de roles, más abajo), y generar otro era la **única**
   forma de cancelar uno. Por eso quitar el borrado no alcanza solo, y entran
   juntas las dos reglas siguientes.
2. **Para quién, opcional.** Al generar hay un campo libre ("Yayo", "Coach de
   línea ofensiva") que se guarda en `invites.note`. Lo ve **solo la
   organización** en su lista de pendientes. Quien recibe el link no lo ve: es
   una nota de quien invita, no un mensaje. Es lo único que dice a quién se
   mandó un link; `invites` no lo guardaba.
3. **La lista de pendientes** vive en el panel de miembros, debajo de las
   personas. Muestra rol, para quién, quién lo generó y cuándo caduca, y cada
   link se puede copiar, mandar por WhatsApp o cancelar. Solo lista links vivos
   (sin usar y sin caducar). Los usados ya se ven como personas; los caducados
   no le sirven a nadie.
4. **Ves y cancelas lo que tú mismo podrías generar.** La lista enseña el link
   completo, y un link de dueño en manos de un administrador es una escalera:
   lo copia, lo usa él mismo y se asciende solo, que es justo lo que impide la
   regla de invitar dueños. Así que un administrador ve que hay una invitación
   de dueño pendiente, pero **sin el link**, y no la puede cancelar. Los demás
   links no le dan nada nuevo: los podría generar él mismo.
5. **Un link es para alguien que todavía no está.** Si quien lo abre ya es
   miembro de esa organización, con el rol que sea, recibe 409 ("este link es
   para otra persona") y el link **no se gasta**. Esto cerró `PD-31` (el dueño
   que gastaba el link de otro) y un caso peor con la misma causa: un
   administrador que abría uno de los veinte links de Coach quedaba como Coach,
   porque el rol de la invitación reemplazaba al suyo.
6. **Cambiar el rol de alguien es un botón**, no una invitación:
   `PATCH /organizations/:id/members/:userId`, en el panel de miembros. Hasta
   aquí la invitación era la única forma de cambiar un rol, y por eso el claim
   tenía que poder reescribirlo. Con la regla 5 esa puerta se cierra y hace
   falta otra. Pide los mismos permisos que invitar: solo quien tiene `duenos`
   nombra dueños. ~~A un dueño no se le cambia el rol desde ahí~~: desde el
   2026-12-30 sí, y lo hace otro dueño (ver "Salir de una organización").

#### Lo que comparten

- **Caducan a los 7 días de generados.** Se resuelve al leer (regla 4): se
  compara contra `created_at`, que ya existe, así que no hay columna nueva ni
  filas que migrar, y un link viejo caduca con la misma regla que uno nuevo.
  Los 7 días viven en una función pura, para que entren al CI. En la entrega,
  un link caducado se ve así al reabrir el modal, con "Generar otro".
- **Se gastan en la misma sentencia que da de alta a la persona.** Hoy se
  revisa `used_at`, se da de alta y se marca en tres pasos, así que dos
  personas que abren el mismo link reenviado al mismo tiempo entran las dos.
  Con un `UPDATE … WHERE used_at IS NULL` dentro del mismo CTE que el alta,
  entra la primera y la segunda recibe 410.
- **La pantalla de llegada dice por qué no sirve**, con un mensaje distinto
  para cada caso: caducado ("pide que te manden otro"), ya usado, "este link es
  para otra persona" (ya eres miembro) y "este equipo ya fue entregado". Hoy
  los dos primeros dicen lo mismo, y decir "ya fue utilizada" de un link que
  nadie usó es decir algo que no pasó.

#### Endpoints nuevos

| Método | Ruta | Tipo | Qué hace |
|-|-|-|-|
| GET | `/invites/teams/:teamId` | Entrega | La entrega vigente de un equipo, o `null` |
| GET | `/invites/organizations/:id` | Con rol | Links vivos de la organización. El link de dueño solo va completo a quien puede invitar dueños |
| DELETE | `/invites/organizations/:id/:inviteId` | Con rol | Cancela un link vivo, con la misma regla que generarlo |
| PATCH | `/organizations/:id/members/:userId` | — | Cambia el rol de un miembro; el de un dueño, solo otro dueño |

La entrega se sigue cancelando con `DELETE /invites/teams/:teamId/owner`, que
ya existe.

**Al desplegar.** Los links sin usar de más de 7 días dejan de servir en ese
momento. Antes de subirlo se cuentan en producción (solo lectura) y se revisa
que ninguno sea uno que alguien esté por abrir. El orden es backend primero: el
frontend viejo sigue funcionando contra él (generar sin nota vale igual, y el
modal viejo de entrega sigue matando el anterior, que es lo de hoy), y el
frontend nuevo contra el backend viejo se queda sin la lista de pendientes, que
se esconde sola si la ruta no existe.

**Cómo se verifica.** `invites-roles.e2e.mjs` comprueba hoy justo la regla que
se va ("una vigente por rol") y se reescribe por tipo:

- **Entrega**: generar otra mata la anterior; la vigente se puede volver a
  leer; la segunda entrega de un equipo da 409; y una invitación con rol a un
  equipo sin entregar, también 409.
- **Con rol**: dos links de Coach vivos a la vez; cancelar uno no toca al
  otro; un administrador no ve el link de dueño ni lo cancela; un miembro que
  abre un link recibe 409 y el link sigue vivo; cambiar el rol no alcanza a un
  dueño.
- **Las dos**: un link caducado da 410.

Y en el navegador, contra `desarrollo-local`: generar varios links seguidos, la
lista de pendientes, "Entregar perfil" abierto dos veces, y que la fila de un
equipo entregado ya no ofrezca ni entregar ni eliminar.

**Resultado (2026-09-23):** la suite pasó de 59 a **122 comprobaciones, 0
fallas**, y todo lo del navegador se vio funcionar. El detalle está en el
CHANGELOG.

### Sin link: el Panel Admin agrega a una cuenta que ya existe

**Decidido y construido el 2026-11-26.** Lo pidió Alfredo después de mandarle a
alguien un link de dueño de PFL: *"creó su cuenta pero creo que no lo hizo desde
el link que le mandé, en lugar de pedirle que acceda al link, vamos a crear la
posibilidad de que yo desde mi panel de admin seleccione a un usuario y poderlo
nombrar como miembro de cualquier organización que yo administre"*.

El link no había fallado. Quien se registra desde él acepta la invitación en el
mismo paso (`InviteClaim` la reclama con el token que le acaba de dar el
registro), y a quien se registró por otro lado el link le sigue sirviendo: lo
abre, elige "Ya tengo cuenta" y lo acepta. Lo que esto quita es tener que
pedírselo.

**Dónde está.** Panel Admin → Usuarios → el menú "⋯" de una cuenta → "Agregar a
una organización". La ventana dice quién es la persona y dónde está hoy, busca
entre todas las organizaciones y ofrece los roles de la elegida. Al confirmar,
la persona entra en ese momento, sin link y sin aceptar nada, y queda exactamente
como si hubiera usado uno: una fila en `organization_members` con ese rol.

Las reglas, y por qué:

1. **Solo el admin de la plataforma.** La invitación existe para que la persona
   acepte. Meter a alguien sin que acepte solo lo hace quien opera la
   plataforma, que ya entra a todas las organizaciones y ya podía generar
   cualquier link para cualquiera: esto no abre una puerta nueva, se ahorra un
   paso. El dueño de una liga sigue invitando con el link.
2. **Cualquier organización**: ligas, equipos, medios, tiendas, clínicas y
   marcas, y no solo aquellas donde Alfredo es miembro: como admin de la
   plataforma las administra todas. Quedan fuera las que se quedaron sin la liga
   o el equipo de detrás (`PD-42`), porque ahí no hay nada que administrar.
3. **Los roles son los de un link**: los del tipo de organización
   (`rolesDeTipo`), con sus etiquetas, Dueño incluido.
4. **A un equipo sin nadie adentro solo se entra como dueño, y eso es la
   entrega.** Lo decidió Alfredo el 2026-11-26. Hace lo mismo que el link de
   "Entregar perfil", y como él en una sola sentencia: `teams.owner_user_id` y la
   fila de dueño. El equipo pasa a administrarse solo, su liga deja de ver su
   padrón y ya no puede entregarlo ni eliminarlo, y le llega "Halcones tomó
   control de su perfil". **No se deshace**, y la ventana lo dice antes de
   confirmar. Sirve para el representante que creó su cuenta sin el link de su
   liga. Ningún otro rol entra primero, por la misma razón que no hay invitación
   con rol a un equipo sin entregar (ver "La entrega"): un coach haría que
   `orgTieneMiembros()` diera el equipo por entregado sin que tenga dueño.
5. **Quien ya está no se toca.** Si ya es miembro, con el rol que sea, la
   respuesta es 409 y nada cambia: su rol se cambia con "Cambiar rol", en el
   panel de esa organización. Es la regla 5 de "La invitación con rol" —un link
   es para alguien que todavía no está— y por la misma razón: volver a dar un
   rol reescribía el de quien ya estaba.
6. **Ni a uno mismo ni a otra cuenta de admin de la plataforma.** Ya entran a
   todo, así que la fila no les daría nada, salvo en una tienda: ahí ser su dueño
   de verdad es lo único que deja conectar su Mercado Pago, porque el permiso
   `cobros` deja fuera al admin de la plataforma a propósito (ver "Compras en la
   vitrina"). Agregarse a sí mismo sería saltarse ese candado con un clic.
7. **Dueño no es "principal".** `owner_user_id` no se mueve —salvo en la
   entrega, donde estaba vacío—, igual que con un link de dueño: entra un dueño
   más, con los mismos permisos que los otros.

**Lo que se entera cada quien.**

- **La liga o el equipo** reciben el aviso de siempre, "Ana López entró a Liga
  del Valle" (`org_admin_claimed`), con lo que de verdad pasó: *"CFBAMX le dio
  acceso como Dueño, sin link de invitación."* Antes de crear un aviso se buscó
  en el catálogo (Panel Admin → Notificaciones), y este ya existía: es el mismo
  hecho —alguien entró— con otra causa, y lo ven los mismos roles. En la
  entrega, la liga recibe `team_claimed` con *"CFBAMX le entregó el perfil a Ana
  López, que ahora administra su información."*, porque el del link dice
  "recibió el perfil con el link de entrega", y aquí eso no pasó. A un medio
  o a una tienda no les llega nada, igual que con un link: la bandeja solo
  recibe avisos de ligas y equipos.
- **La persona** no recibe nada de la app: la bandeja no tiene avisos por
  persona y el correo está apagado (`PD-38`). Lo ve en Mi panel la próxima vez
  que entre. Por eso la ventana termina con "Avisarle por WhatsApp", con el
  mensaje ya armado.

**El link que no se usó sigue vivo.** La app no sabe a quién se mandó —la nota es
opcional—, así que no lo cancela sola: podría ser de otra persona. Al terminar,
la ventana enseña los links sin usar de esa organización, cada uno con
"Cancelar". Si la misma persona abre el suyo después, recibe 409 ("ya eres
parte"), el link no se gasta y caduca solo a los 7 días.

**No hay columna nueva.** Quién agregó a quién queda en el aviso, igual que con
un link queda en `invites`. En un medio o una tienda no queda más que la fila de
miembro; un registro aparte está en "Fuera de esta versión".

**Esto cierra `PD-13`**, el rescate de un equipo cuyo único dueño perdió acceso a
su cuenta (a su correo, que es el caso que dejó la recuperación de contraseña):
su cuenta nueva se agrega como dueño desde aquí. Hasta este día la salida eran
dos pasos que no estaban en ninguna pantalla —invitarla y cederle el puesto con
`transfer-owner`—. La cuenta vieja se queda como un dueño más.

#### Borrar una cuenta no vacía un equipo

Salió al construir lo de arriba (`PD-51`, que nació y se cerró ese mismo día):
**Panel Admin → Usuarios → "Eliminar usuario" podía dejar vacío un equipo
entregado.** `organization_members` se borra en cascada con la cuenta, así que si
era la única persona del equipo, `orgTieneMiembros()` lo daba otra vez por **sin
entregar**. Su liga volvía a ver "Entregar perfil" y podía generar el link,
reclamarlo ella misma y quedarse con el padrón del club, la puerta trasera que
"entregado es entregado" había cerrado. Lo alcanzaba solo el admin de la
plataforma, que es el único que borra cuentas.

Desde el 2026-11-26:

- **No se borra la cuenta del único dueño de un equipo**: la respuesta es 409 y
  dice cuál. Primero se agrega a otro dueño desde la misma pantalla, con "Agregar
  a una organización". Un equipo siempre conserva un dueño —desde su panel no se
  puede quitar ni cambiarle el rol al último—, así que la única persona de un equipo es
  siempre su único dueño, y la regla cubre los dos casos. Las ligas y las demás
  organizaciones no llevan este candado: no tienen padrón.
- **Si se borra la del principal, el puesto pasa a otro dueño.** Antes
  `owner_user_id` quedaba vacío, y la fila del equipo en el panel de su liga lo
  enseñaba como "Sin entregar" con "Entregar perfil" y "Eliminar equipo", que el
  servidor después negaba con 409.
- **El diálogo dice lo que de verdad se borra.** Decía que se iban "su liga y
  todos sus datos", y la liga no se borra (`owner_user_id` es `ON DELETE SET
  NULL`). Lo que sí se va con la cuenta son sus predicciones y sus quinielas —deja
  de salir en los rankings, incluido el concurso de ONEFA— y su acceso a cada
  organización.

#### Endpoints

| Método | Ruta | Qué hace |
|-|-|-|
| GET | `/admin/users/:id/organizations` | La persona, dónde está hoy y las organizaciones a las que se puede agregar, cada una con sus roles y si es una entrega |
| POST | `/admin/organizations/:id/members` | Agrega a `user_id` con `role`. En un equipo sin nadie adentro, es la entrega |
| DELETE | `/admin/users/:id` | Ya existía. Ahora contesta 409 si la cuenta es la del único dueño de un equipo, y pasa el puesto principal a otro dueño |

Las reglas que no necesitan la base viven en `utils/accesoSinLink.js`, con sus
pruebas; el recorrido completo, en la sección 23 de `invites-roles.e2e.mjs`.

**En producción desde el 2026-11-26** (`f078ab3`; el despliegue está en el
CHANGELOG). Antes de subirlo se verificó contra `desarrollo-local`.
`invites-roles.e2e.mjs`: 380 ok y 0 fallas, 58 de ellas nuevas. Cubren quién puede,
la lista de la ventana, agregar a una liga con su aviso y lo que trae su panel,
quien ya está, los roles y las cuentas que no valen, el admin agregándose a sí
mismo o a otro admin a una tienda, la tienda sin aviso, el link que sigue vivo y
se cancela, la entrega con su aviso y lo que pierde la liga, borrar una cuenta con
y sin otro dueño —con el puesto principal que pasa— y el rescate de `PD-13`. Hay
24 unitarias nuevas: 16 del backend (`accesoSinLink.test.mjs`) y 8 del frontend.
En el navegador, con un escenario armado por la API y sin tocar filas copiadas de
producción, se revisó a 1280 y a 360 px: agregar como dueño a una liga, cancelar
desde "Listo" el link que no se usó, la entrega con su advertencia en rojo, el
equipo apareciendo solo en Organizaciones y "Eliminar usuario" negándose con su
motivo.

#### Fuera de esta versión

- **Que el dueño de una liga agregue por correo, sin link.** Abriría dos cosas que
  el link cuida: meter a alguien sin que acepte, y averiguar si un correo tiene
  cuenta en CFBAMX.
- **Cambiar el rol o quitar a alguien desde el Panel Admin.** Eso vive en el panel
  de cada organización, y repetirlo aquí es repetir sus candados.
- **Un registro de quién agregó a quién** que no dependa del aviso.

### Salir de una organización: retirarse, quitar y dejar de ser dueño

**Decidido por Alfredo el 2026-12-30** y construido el mismo día. Cierra `PD-32`.

"Los roles" decía que todos los dueños son iguales y que quien quiera se retira.
La pantalla decía otra cosa: a cualquier dueño, aunque hubiera otros dos, "Cede el
puesto para poder retirarte", y a otro dueño no se le podía quitar. Un equipo que
lleva una familia no podía sacar a ninguno de los suyos.

La razón del candado era real, pero más angosta. `leagues.owner_user_id` y
`teams.owner_user_id` guardan a **una** persona, y a esa la siguen autorizando las
guardas aunque no tenga su fila en `organization_members`. Y hay algo más que no
estaba escrito: `config/schema/` **vuelve a dar de alta como dueño a esa persona en cada
arranque**. Quitarle la fila sin mover la columna la regresaba sola, con el
siguiente despliegue o la siguiente vez que Render despertara.

**Las cuatro decisiones.**

1. **Nadie tiene que ceder el puesto.** Si se va quien está en `owner_user_id`, esa
   columna pasa sola al dueño más antiguo que quede, en la misma transacción. Es lo
   que ya hacía borrar la cuenta del principal de un equipo. "Principal" deja de
   existir en pantalla: se quitan el botón "Hacer principal" y
   `POST /organizations/:id/transfer-owner`.
2. **Un dueño puede quitar a otro sin su permiso**, también a quien registró la liga o
   el equipo. Es lo que ya prometían la tabla de roles y la ventana de invitar. Quien
   nombra a un dueño le da ese poder, y si sale mal, el rescate es el Panel Admin:
   "Agregar a una organización". Un administrador no puede quitar a un dueño ni
   cambiarle el rol.
3. **Al quitar a alguien se cancelan los links que pudo copiar.** La lista de
   invitaciones pendientes enseña el link completo, así que a quien quitan le
   bastaba con haber guardado uno para volver a entrar mientras siguiera vivo. Se
   cancelan los que esa persona podía ver: todos si era dueño, y los que no son de
   dueño si era administrador, que esos nunca los ve. Los demás roles no ven
   ninguno. **Si se retira por su cuenta, los links siguen vivos**: nadie la está
   sacando, y pueden estar en el WhatsApp de veinte coaches. Los links de entrega de
   los equipos de una liga siguen la misma regla (abajo, "Los links de entrega").
4. **Se avisa a quienes se quedan**: "Ana López ya no tiene acceso a Liga del Valle"
   (`org_member_left`), con quién la quitó o que se retiró, el rol que tenía y cuántas
   invitaciones se cancelaron con su salida. Lo ven los mismos que ven quién entra:
   dueño y administrador. Un medio o una tienda no lo reciben, porque la bandeja
   solo guarda avisos de ligas y equipos.

**Lo que se sigue de ahí.**

- **Siempre queda al menos un dueño.** Al único dueño, la pantalla le dice que
  primero nombre a otro con "Cambiar rol" o lo invite. Se revisa con la
  organización bloqueada (`FOR NO KEY UPDATE`) y no antes: con la revisión suelta,
  dos dueños que se retiran al mismo tiempo se ven el uno al otro y se van los dos.
- **"Cambiar rol" también sirve con dueños**, y lo hace otro dueño. Es la forma de
  dejar de ser dueño sin salirse. Nadie se baja a sí mismo: por un clic se quedaría
  sin poder volver a subirse.
- **Bajar de rol también cancela links**, con la misma regla: los que esa persona
  podía ver y ya no. Sin eso, un dueño al que bajan a administrador se guardaba un
  link de dueño.
- **El Mercado Pago de una tienda no se desconecta solo.** Si se va quien lo conectó,
  la ventana avisa que los cobros siguen llegando a esa cuenta. Desconectarlo
  frenaría las ventas, y eso lo decide un dueño en "Cobro y entrega".
- **Quien se retira sale del panel** y llega a "Mi panel", que ya no lo enseña. Antes
  se quedaba en una pantalla que contestaba "No tienes permiso".

**Los links de entrega.** Decidido por Alfredo el 2026-12-30. Cierra `PD-60`. El dueño
y el administrador de una liga ven también el link de entrega de cada equipo sin
entregar, y con ese link alguien se queda de dueño del equipo una sola vez, sin vuelta.

- **Al quitar a esa persona se cancelan los que sigan vivos, y la ventana dice de qué
  equipos.** Con sus nombres y no con un número, y todos aunque sean muchos: ese link
  suele estar ya en el WhatsApp de un representante, y quien se queda tiene que saber
  a quién mandarle otro. No se pregunta uno por uno, porque quien quita a alguien no
  tiene cómo saber cuáles copió.
- **Bajarla a tesorero o a visor también los cancela**: deja de poder entregar equipos.
  De dueño a administrador no, que los sigue viendo. Y si se retira por su cuenta
  siguen vivos, igual que las invitaciones con rol.
- **Un equipo ya entregado no se nombra**, aunque le haya quedado un link sin usar: ese
  link ya no abre nada, y pedirle a alguien que genere otro sería mandarlo a un botón
  que no existe.
- **El aviso a quienes se quedan dice de qué equipos**, para que lo sepa también quien
  no hizo el cambio y sí había mandado el link.
- **El aviso de la entrega dice quién recibió el equipo** (`team_claimed`): *"Ana López
  recibió el perfil con el link de entrega y ahora administra su información."* Antes
  decía que "el equipo" había iniciado sesión, sin nombre, y ese aviso es lo único con
  lo que una liga se da cuenta de que su link lo usó otra persona.

| Método | Ruta | Qué hace |
|-|-|-|
| GET | `/organizations/:id/members` | Suma `invite_roles` (de qué roles ve los links cada quien), `hands_over_teams` (si ve los de entrega) y, en una tienda, `connected_payments` |
| DELETE | `/organizations/:id/members/:userId` | Quita a alguien, o se retira uno mismo. 403 si es dueño y quien quita no lo es; 409 si es el único dueño. Contesta `canceled_invites` (cuántas) y `canceled_handovers` (los nombres de los equipos) |
| PATCH | `/organizations/:id/members/:userId` | Cambia el rol, también el de un dueño, con las mismas dos respuestas. Contesta lo mismo |
| GET | `/invites/organizations/:id` | Suma `handovers`: los equipos de la liga con un link de entrega vivo, sin el link |

Las reglas que no necesitan la base viven en `utils/salidaDeMiembros.js`, con sus
pruebas; lo que la pantalla ofrece sobre cada persona, en `utils/miembros.js` del
frontend; el recorrido completo, en las secciones 24 y 25 de `invites-roles.e2e.mjs`.

**En producción desde el 2026-12-30.** Antes se verificó contra `desarrollo-local`:
`invites-roles.e2e.mjs`, 460 ok y 0 fallas; contra el código de antes marca 28. La
prueba de los dos dueños que se retiran al mismo tiempo se corrió además contra una
copia sin el candado: 14 de 15 veces la organización se quedó sin nadie; con él,
ninguna de 15. En el navegador, a 1280 y a 360 px: la lista como la ven un dueño y un
administrador, cada ventana con sus avisos, retirarse y llegar a "Mi panel", y el aviso
en la bandeja de quien se queda.

**Los links de entrega, en producción desde el 2026-12-30.** Con ellos la suite llega a
487 ok y 0 fallas; el código de antes falla en 18 de las 27 nuevas. Entre ellas, usar el
link y quitar a quien lo pudo copiar en el mismo instante: en 8 de 8 o se entregó o se
canceló, nunca las dos (4 y 4). En el navegador, a 1280 y a 360 px: las ventanas de
"Quitar acceso" y "Cambiar rol" con dos equipos y con catorce, volver a generar el link en
Equipos, usarlo, y los dos avisos en la bandeja.

**Fuera de esta versión.**

- **Avisar cuando el admin de CFBAMX borra una cuenta.** Ahí la persona sale de todas
  sus organizaciones a la vez, y hoy no se le dice a ninguna. Sus links tampoco se
  cancelan (`PD-61`).
- **Que un tesorero, un visor, un editor de roster o un coach se retire solo.** No ven
  "Quién tiene acceso": lo quita un dueño o un administrador.

### Cómo está hoy, y qué falta

**Los cinco pasos, hechos (2026-09-20).** El modelo entero corre: el backend
decide por permiso y el frontend esconde lo que cada rol no puede. Lo que
quedó abierto no eran pasos de este plan, y ya se cerró: está al final de esta
sección. Lo que corre hoy:

- El esquema acepta los seis roles y el catálogo (`utils/orgRoles.js`) dice
  cuáles valen para cada tipo de organización, cómo se leen en pantalla y qué
  puede cada uno.
- **La liga no entra al dominio del club**, en ningún estado del equipo.
- **La invitación lleva rol** y el claim lo escribe. Reclamar un equipo da de
  alta a su representante como dueño de la organización del equipo.
- **Los seis roles hacen algo distinto.** Las guardas de `ownership.js` se
  piden por permiso (`guardaDeLiga('cobranza_liga')`, `guardaDePartido('marcadores')`,
  `guardaDeEquipo('estructura', 'ver')`…) y la lista de roles sale del catálogo,
  nunca escrita a mano en una ruta.
- **La entrega de un equipo es de una sola vía**, y ya no se confunde con su
  participación en los torneos de la liga.
- **El frontend esconde lo que cada rol no puede hacer**, preguntándole al
  backend (`my_permissions` en `/auth/me`) en vez de repetir la tabla de
  permisos. Esconde **acciones**, no información: un coach conserva la pestaña
  de Perfil y la ve sin poder editarla.

Lo que quedó abierto, y **no** era parte de estos cinco pasos:

- ~~**`teams.league_id` todavía significa dos cosas**~~ —"esta liga lo
  administra" y "este equipo sale en la lista de esta liga"— **cerrado el
  2026-12-29**: solo dice qué liga lo creó, y da permisos nada más mientras el
  equipo no se entrega. Ver "Un equipo vive en varias ligas", abajo.
- ~~`DELETE /manage/teams/:id` es un `DELETE FROM teams` pelón~~ — **cerrado el
  2026-09-21**: un equipo solo se elimina mientras nadie más lo administre, y el
  diálogo dice lo que se lleva. Ver "Quién puede eliminar un equipo, y por qué
  ese candado y no otro".
- ~~**El visor no tiene pantalla propia**~~ — **cerrado el 2026-09-20**: pasa
  lista encima del roster público y captura por jugada en
  `/partidos/:matchId/estadisticas`. Ver "Roster público y pase de lista" y
  "Estadísticas por jugada". La hoja de visoría sigue sin diseñarse, a
  propósito: se arma con lo que la captura ya esté produciendo.

### Un equipo vive en varias ligas

**Decidido por Alfredo, construido y en producción desde el 2026-12-29** (cierra
`PD-07`). Es la otra mitad de "Administrarse solo y participar son dos preguntas
distintas": hasta ese día la columna `teams.league_id` contestaba las dos, y por
eso una liga seguía pudiendo cambiarle el nombre y el logo a un equipo que ya
había entregado, y ver su cuenta con cualquier otra liga.

| La pregunta | Quién la contesta |
|---|---|
| **¿Quién administra al equipo?** | Sus miembros, si ya se entregó. Si no, **la liga que lo creó** |
| **¿En qué ligas juega?** | `league_teams`: las que sean, sin que una sepa de las otras |
| **¿En qué torneos?** | `branch_teams`, una fila por rama. Decide cada liga en lo suyo |

`teams.league_id` no se borra ni se vacía al entregarlo. Desde ese día significa
una sola cosa, **"la liga que lo creó"**, y da permisos solo mientras el equipo
no se administra solo. Se resuelve al leer (regla 4): `guardaDeEquipo` pregunta
primero si el equipo ya tiene a alguien adentro, con `orgTieneMiembros()`, la
misma pregunta de todo lo demás. No se migró ninguna fila.

#### Las cuatro decisiones

1. **La liga invita y el equipo acepta.** Así entra a una liga un equipo que ya
   existe. Antes una liga podía agregar a cualquiera sin preguntarle, y la
   búsqueda para encontrarlo le contestaba a cualquier cuenta con todas las
   columnas de cualquier equipo, incluido uno sin publicar. Crear un equipo nuevo
   en la liga sigue igual: nace siendo suyo.
2. **El perfil de un equipo entregado lo edita solo el equipo**: nombre, logo,
   contacto, redes y links. Juega en varias ligas y es uno solo; si cada una
   pudiera cambiarle el nombre, se lo cambiaría a las demás. El admin de CFBAMX
   sigue pudiendo corregirlo.
3. **El roster de torneo lo siguen capturando los dos**, el equipo y la liga de
   esa rama. Es un documento que el equipo le entrega a la liga, y hay equipos
   que no usan la app y le mandan el Excel. No depende de quién creó al equipo,
   sino de la rama: cada liga ve y edita solo los rosters de sus ramas, y no los
   que ese equipo tiene en otra liga. (Este README decía que ese permiso salía de
   `teams.league_id`. No era cierto: `branchTeamOwnerRequired` siempre preguntó
   por la liga de la rama.)
4. **Por un equipo sin entregar contesta la liga que lo creó**, que es quien lo
   administra. Si se entrega con una invitación pendiente, la contesta el equipo:
   quién contesta también se resuelve al leer.

#### La invitación

Vive en `league_team_invites`: `pending`, `accepted`, `declined` o `cancelled`,
con quién invitó y quién contestó. Una sola pendiente por liga y equipo, cuidado
por un índice único. Invitar, aceptar y rechazar piden el permiso
`participacion` —dueño y administrador, en la liga y en el equipo—; el tesorero y
el coach no deciden dónde juega su equipo.

- **Mientras está pendiente**, el equipo no sale en la página de la liga, no se
  le puede cobrar ni inscribir en una rama. La liga sí puede escribir su nombre
  en el calendario, como el de cualquiera: esos partidos se enlazan solos cuando
  acepta (ver "Un partido y sus equipos").
- **Al aceptar** nace la fila de `league_teams` y la invitación queda contestada,
  en una sola sentencia. No cambia nada más: la liga no ve su padrón, ni sus
  cuotas, ni su cuenta con otra liga, y no edita su perfil. Ve lo de siempre de
  un equipo que juega con ella: el roster de sus ramas y lo que le debe. Tampoco
  recibe los ajustes de sus cuotas —si cobra mensualidad, qué día y desde
  cuándo—, que viven en la fila del equipo y hasta el 2026-12-29 le llegaban al
  panel de la liga con lo demás, sin que ninguna pantalla los usara
  (`equipoParaLaLiga()`, `utils/leagueInvites.js`). Y el que salía en el home
  porque así lo decidió sigue saliendo, aunque la liga no esté publicada (abajo).
- **Cada lado se entera en su bandeja**: `league_team_invite` a quien contesta y
  `league_team_answer` a la liga que invitó.
- **La liga que lo creó no se invita a sí misma.** Si lo sacó y el equipo sigue
  sin entregar, lo regresa sin preguntarle a nadie: ella es quien contestaría. Si
  ya se entregó, lo invita como cualquier otra.

**Qué equipos encuentra la búsqueda.** Los que ya se ven en el home —de una liga
pública, o que decidieron mostrarse— y los que esa misma liga creó y sacó. De los
demás contesta como si no existieran: una liga sin publicar no tiene por qué
saber qué equipos tiene otra igual. A un equipo así se le dice que se muestre en
el home, o que su liga se publique. Tampoco sale uno que nadie administra (sin
entregar y sin liga), porque nadie podría aceptar.

#### Entrar a una liga sin publicar no lo saca del home

Hasta el 2026-12-29 "Mostrar en el home" solo contaba mientras el equipo no
jugara en ninguna liga. Con la invitación eso se volvió una trampa: un equipo que
ya salía en el home desaparecía al aceptar la de una liga que todavía no se
publica, y en su perfil ya no estaba el botón para regresar.

Ahora es una sola regla, en `equipoEnElHomeSql()` (`utils/leagueInvites.js`), y
con ella contestan el home, la búsqueda de arriba y Panel Admin → Organizaciones:
**sale si juega en una liga publicada, o si él decidió mostrarse**. El botón está
en su perfil mientras ninguna de sus ligas esté publicada; con una publicada sale
por ella, y no hay nada que decidir. El home no dice que juega en una liga sin
publicar. Con los 478 equipos de `desarrollo-local`, el único que cambió de lugar
es el que crea la prueba.

#### Sacar de la liga

Lo hace la liga, para cualquier equipo de su lista, se administre solo o no. Se
borra su fila de `league_teams` y nada más: ver "Sacar a un equipo". Deja de
salir en su página y ya no se le pueden cargar cobros, pero su cuenta sigue
abierta y el equipo la sigue viendo mientras tenga movimientos ("Un equipo puede
deberle a varias ligas"). Si está inscrito en una rama, ahí sigue hasta que se
le saque también de ahí. Sus partidos se le quedan aunque después alguien corrija
el marcador ("Editar un partido no le quita su equipo").

#### Eliminar un equipo que ya juega en otra liga

El candado de "Quién puede eliminar un equipo" era que nadie más lo administrara,
y la razón, que lo único que se pierde es de la liga que lo borra. Con varias
ligas eso deja de ser cierto: la que lo creó podría borrar uno sin entregar que
ya juega en otra, y se llevaría la cuenta y el roster de esa otra. Por eso ahora
también contesta 409 si el equipo está en la lista de otra liga, inscrito en una
de sus ramas o con movimientos en su cuenta.

#### Endpoints — `routes/leagueInvites.js` (`/api/league-invites`)

| Método | Ruta | Qué hace |
|-|-|-|
| GET | `/leagues/:leagueId/teams?q=` | Busca equipos que ya existen, con sus ligas y si ya es miembro o ya se le invitó |
| POST | `/leagues/:leagueId` | Invita a `team_id`. 201 con `joined: true` si entró directo |
| DELETE | `/leagues/:leagueId/:inviteId` | Cancela una invitación que nadie ha contestado |
| GET | `/teams/:id` | Las invitaciones pendientes de un equipo |
| POST | `/:inviteId/accept` · `/:inviteId/decline` | Contesta quien administra al equipo |

Las que mandó una liga, y las que le toca contestar por equipos suyos sin
entregar, viajan en su árbol (`GET /leagues/:leagueId/tree`, `team_invites`).

**Se quitaron tres puertas que saltaban el permiso del equipo**, y ninguna tenía
pantalla: `POST /leagues/:leagueId/roster` (agregar sin preguntar),
`POST /leagues/tournaments/:id/teams` (invitarlo a un torneo sin preguntar) y
`GET /manage/teams/search`. Y `POST /manage/branches/:id/teams` ya no acepta
cualquier equipo: pide que sea de la liga, o que ya fuera invitado de ese torneo.
Los invitados que ya existían en `tournament_teams` se siguen leyendo igual.

#### En pantalla

- **El panel de una liga → Equipos.** Junto a "+ Equipo" está "Invitar equipo",
  que busca uno que ya existe. Las invitaciones sin contestar van arriba de la
  tabla: las que mandaste, con "Cancelar", y las que te toca contestar por un
  equipo tuyo sin entregar. Esas últimas salen también en Resumen, en "Lo que te
  toca", y prenden el número amarillo de Equipos en el menú. Cada fila dice cómo
  está el equipo: "Sin entregar", "Se administra solo" o "Lo administra" otra
  liga, y si hay de estos últimos la tabla suma el filtro "De otra liga".
  "Editar" sale solo en los que administras tú, y "Sacar de la liga", en todos.
- **El panel de un equipo.** La invitación sale arriba, en cualquiera de sus
  secciones, con lo que la liga va a poder ver y lo que no. El encabezado dice
  todas sus ligas; Resumen junta lo que se les debe ("Con tus ligas"), y los
  rosters dicen de cuál es cada uno cuando son varias.
- **"Mi panel" y Panel Admin → Organizaciones** dicen las ligas en las que juega
  un equipo entregado. De uno sin entregar, la que lo creó.
- **La ventana de editar un partido** conserva a un equipo que ya no está en la
  liga, o que se cambió el nombre ("Editar un partido no le quita su equipo").

Las funciones que lo deciden son puras y tienen sus pruebas:
`utils/leagueInvites.js` (backend), y `utils/teamLeagues.js`,
`utils/leaguePanel.js` y `utils/matchTeams.js` (frontend). El recorrido completo,
con dos ligas, un equipo entregado, uno sin entregar y uno independiente, es la
suite `billing-multiliga.e2e.mjs`; lo de sus partidos, `enlace-de-equipos.e2e.mjs`.

**Al desplegar**, el frontend nuevo llega unos minutos antes que el backend. En ese
rato lee `teams.league_id` como antes y no enseña lo que el backend todavía no
manda: ni invitaciones, ni el botón de "Invitar equipo". Se comprobó con el
backend de antes corriendo junto a las pantallas nuevas.

#### Fuera de esta versión

- **Que un equipo se salga de una liga por su cuenta.** Hoy lo saca la liga, que
  es quien decide quién juega en ella. Un equipo que no quiere seguir se lo dice.
- **Limitar cuántas veces se invita a quien ya dijo que no.** La liga puede volver
  a invitarlo; si alguien abusa, el lugar es la misma ruta.
- **Invitar a un equipo a un solo torneo.** Entra a la liga, y la liga lo inscribe
  en las ramas que quiera.

### Cómo se construyeron los roles, paso a paso

El orden para construirlo no es arbitrario: cada paso deja el anterior
verificable.

1. ~~Migración aditiva del `CHECK` en `db.js`, y el catálogo de roles por tipo
   de organización~~ — **hecho el 2026-09-20**. El catálogo quedó en
   `utils/orgRoles.js` y **no** en `utils/orgMembers.js` como decía este plan:
   ese importa `db`, así que nada de ahí se puede probar sin Postgres, y la
   gracia era justamente que entrara al CI. `config/schema/` **importa** la lista de
   roles en vez de repetirla, así que la base no puede aceptar un rol que el
   código no conozca (regla 6). Trae 24 pruebas nuevas —148 → 172— y la
   migración se verificó contra la base real dentro de una transacción con
   `ROLLBACK`: acepta los seis valores, rechaza uno inventado y no movió
   ninguna de las 19 filas.
2. ~~Partir `teamOwnerRequired`~~ — **hecho el 2026-09-20**. No se partió en
   dos mitades sino que se **agregó** `teamClubRequired` y `teamOwnerRequired`
   quedó intacta: la liga no perdió nada de lo que sí le toca. `playerBilling.js`
   entero pasó a la guarda nueva (12 rutas), y `assertEntryAccess` —que dejaba
   entrar a la liga por otros dos caminos, membresía en su organización y
   `owner_user_id` de la liga— también. Las dos suites e2e dieron **40/0 y 21/0
   antes y después**, idénticas; pero ninguna cubre este cambio, porque las dos
   usan un equipo independiente cuyo dueño es el propio actor y nunca hay una
   liga intentando entrar. Se verificó aparte, con un recorrido de 13
   comprobaciones sobre los tres estados (sin entregar → 409, entregado y
   preguntando la liga → 403, entregado y preguntando el equipo → 200), más que
   la liga no puede cancelar un movimiento del libro del club.
3. ~~`allowedRoles` en `routes/billing.js` y `routes/playerBilling.js`~~ —
   **hecho el 2026-09-20**, y más ancho de lo que decía este plan, porque al
   construir el 4 primero salió que el agujero no estaba en esos dos archivos
   sino en `isOrgMember()`: su lista por defecto incluía `'editor'`, así que
   un visor invitado con el paso 4 pasaba **todas** las guardas de
   `ownership.js`, los dos libros incluidos. Era inofensivo mientras no hubiera
   forma de crear un `editor` y dejó de serlo el día que la invitación llevó
   rol. El default bajó a `['owner', 'admin']` —el suelo— y las guardas se
   volvieron **fábricas por permiso**: `guardaDeLiga`, `guardaDePartido` y
   `guardaDeEquipo` reciben el dominio que la ruta toca y le preguntan al
   catálogo quiénes son esos roles. Un partido se guarda ahora con dos permisos
   distintos —`marcadores` para editarlo, `partidos` para borrarlo—, que es la
   única forma de que el visor exista sin poder desaparecer un resultado.
   No movió el acceso de nadie: al 2026-09-20 no había una sola fila con rol
   distinto de `owner` o `admin`, y los dos tienen todos los permisos salvo
   `duenos`.
4. ~~Invitación con rol, y la entrega que puebla la organización~~ —
   **hecho el 2026-09-20**, antes que el 3 y por eso mismo fue el que destapó
   lo de arriba.
   `invites.role` nace NULL y una invitación vieja vale lo que valía —'admin'
   las de organización, 'owner' las de equipo—, así que no hay ventana de
   incompatibilidad al desplegar ni backfill que correr. El rol se valida
   contra el **tipo** de organización (`esRolValido`), que es la validación
   que un `CHECK` no puede hacer, e invitar a otro **dueño** exige el permiso
   `duenos`: un admin que pudiera nombrar dueños se ascendería solo.
   Reclamar un equipo escribe `owner_user_id` y da de alta al representante
   como `owner` de la organización **en una sola sentencia con CTE** —a la
   mitad quedaría un equipo con dueño y sin miembros, que es justo el estado
   que este paso vino a eliminar— y con eso se retiró el respaldo por
   `owner_user_id` de `teamClubRequired`, que ahora es la única guarda del
   archivo sin respaldo: ahí un segundo camino no sería una red, sería una
   segunda puerta al padrón.
   Tres cosas que no estaban en el plan y salieron al construirlo:
   **la entrega es de una sola vía** —construir el espejo de la entrega
   ("revocar vacía la organización") fue lo que dejó ver que "revocado" era el
   concepto equivocado, y terminó borrándolo en vez de arreglándolo—,
   **"una invitación vigente a la vez" se volvió un error** con roles
   —generar el link del tesorero mataba en silencio el del coach que se mandó
   hace diez minutos, así que ahora es una vigente *por rol*— y la regla del
   rol por defecto vive en `utils/orgRoles.js` y no en la ruta, por lo mismo
   que el catálogo: un link repartido por WhatsApp hace tres días no se puede
   volver a probar a mano, y solo lo puro entra al CI.

**Cómo se verificaron los pasos 3 y 4** (van juntos, se hicieron juntos): 5
pruebas unitarias nuevas (91 → 96); 22 comprobaciones de SQL contra la base real
dentro de una transacción con `ROLLBACK` —el CHECK acepta los seis valores y
rechaza uno inventado, `invites.role` quedó NULL en las 7 filas que ya había, y
no se movió ningún miembro de otra organización—; las dos suites de cobranza en
**40/0 y 21/0**, idénticas a las del paso 2; y una **suite e2e nueva**,
`tests/invites-roles.e2e.mjs`, con **59 comprobaciones** sobre las rutas vivas.
Esa última es lo único que podía atrapar que un 403 le tocara a quien no era, y
cubre las dos mitades: que el tesorero del club sí vea el padrón y el coach no,
que el visor edite el marcador y no pueda borrar el partido, que ningún rol de
liga alcance el padrón, y que entregar un equipo no lo saque de sus torneos.
Las dos de cobranza no cubren nada de esto —usan un equipo independiente cuyo
dueño es el propio actor, así que nunca hay una liga entregando nada— y por eso
hizo falta la tercera.
5. ~~Frontend: selector de rol al invitar, las etiquetas nuevas, y esconder lo
   que cada rol no puede hacer~~ — **hecho el 2026-09-20**.

   **El frontend no tiene la tabla de permisos, y ese es el punto.** `/auth/me`
   manda, por cada liga y equipo, `my_role`, `my_role_label` y
   `my_permissions` ya resueltos; el frontend solo pregunta
   `puede(entidad, 'cuotas_club')` desde `utils/permisos.js`. La tabla vive en
   un solo lado (regla 6) y un rol nuevo no obliga a tocar el frontend. Las
   etiquetas viajan resueltas por lo mismo: `treasurer` se lee "Tesorero de
   liga" en una liga y "Tesorero" en un equipo, y `editor` nunca se lee
   "editor" a secas.

   **Esconder no es proteger, y está escrito en el archivo** para que nadie lo
   confunda después: quien decide es la guarda del backend, que vuelve a
   preguntar en cada petición. Un permiso de más enseña un botón que va a dar
   403; uno de menos esconde algo que sí se podía. `puede()` falla cerrado.

   **Se esconden acciones, no información.** Un coach conserva su pestaña de
   Perfil —la ve, no la edita— y su Resumen dice qué es lo suyo, en vez de
   quedarse vacío. El rol existe para mirar el equipo; esconderle el equipo lo
   dejaba sin nada. El editor de roster entra a la misma pestaña "Padrón" que
   el tesorero y ve **solo** los rosters de torneo: ni siquiera se le pide el
   padrón del club al backend, porque pedirlo sería pintar un 403 en rojo por
   algo que no es un error.

   **Dos defectos que este paso destapó** —los dos porque el selector hace
   posible, por primera vez, que haya más de un dueño—:

   - `transfer-owner` degradaba a **todos** los dueños para promover a uno.
     Ahora solo se mueve quien cede, y ceder lo decide quien tiene el permiso
     `duenos` y no "el owner que la consulta devuelva primero".
   - El botón "Quitar rep." de la liga ahora contesta 409 siempre. Se cambió
     por lo que de verdad se puede hacer: **entregar** (mientras nadie lo haya
     reclamado) y **cancelar esa entrega**. Un equipo ya entregado se lee
     "👤 se administra solo" y no ofrece ninguna acción sobre su acceso.

   **Verificado en el navegador** (regla de CLAUDE.md), con los seis roles
   repartidos en una liga y un equipo de prueba contra la rama de Neon:

   | Quién | Qué vio |
   |---|---|
   | Coach | Resumen y Perfil. Perfil sin botón de editar. Cero errores en consola |
   | Editor de roster | Resumen y Padrón —solo rosters de torneo— y Perfil |
   | Tesorero del club | Resumen, Finanzas, Padrón, Con la liga, Perfil. Sin "Administradores" |
   | Dueño del equipo | Las seis pestañas |
   | Visor de liga | Solo "Ver mi página": ni cobranza, ni editar liga, ni + Torneo |
   | Admin de liga | El rol "Dueño" aparece deshabilitado con "solo un dueño puede repartirlo" |

   También se revisó el link de invitación **sin sesión**: dice "Te invitaron a
   Liga QA como **Tesorero de liga**" antes de pedir cuenta, que es lo único
   que esa página pública existe para contestar. Y el 409 de una entrega
   repetida se lee como explicación —"ya se administra solo… su participación
   en tus torneos no cambia"— en vez de como error rojo.

   **La ventana de despliegue se cerró a mano.** El backend (Render) y el
   frontend (Vercel) salen del mismo push y Vercel termina primero, así que
   durante unos minutos el frontend nuevo le habla al backend viejo. Dos
   detalles lo cubren: `puede()` distingue "no vino `my_permissions`" —backend
   viejo, se ve lo de siempre— de "vino y no trae el permiso" —se esconde—, en
   vez de dejar a todo el mundo con el panel sin pestañas; y el selector de rol
   se cae a "Administrador" si `GET /organizations/:id/roles` todavía no
   existe, que es justo lo que ese backend sabe entregar. Al revés (backend
   nuevo, frontend viejo) ya funcionaba: el cuerpo sin `role` entrega 'admin'.

   **Lo que este paso NO tocó**, y se nota en pantalla: el panel del visor
   sigue siendo el de la liga con casi todo apagado. No se le construyó una
   pantalla propia a propósito — su trabajo real (pasar lista, capturar,
   la hoja de visoría) es otra cosa y no está diseñada. Ver "Pendientes
   abiertos".


`DELETE /manage/teams/:id` era independiente de los cinco pasos, y se cerró el
2026-09-21 con un candado distinto al que este plan anotaba: no "409 si hay
movimientos", sino "409 si alguien más lo administra". El porqué está en "Quién
puede eliminar un equipo, y por qué ese candado y no otro".

> La contradicción que este plan tenía anotada aquí —"Entregado es entregado"
> contra "Revocado"— **se disolvió el 2026-09-20**, y no arreglándola sino
> quitando el concepto equivocado. No eran dos reglas que no cuadraban: era un
> botón contestando dos preguntas distintas. Ver "Administrarse solo y
> participar son dos preguntas distintas", arriba.

> Vale la pena dejar escrito que el terreno estaba limpio: al 2026-09-19 los
> dos libros tenían **cero movimientos**, ningún equipo había sido entregado y
> no existía ni un `editor`. No hay datos que migrar, y esa es justo la razón
> para hacerlo ahora y no después.

### Jubilar `teams.league_id` — lo que se fue el 2026-09-22

**Construido.** Los pasos anteriores le quitaron a esa columna los dos usos que
movían dinero o repartían acceso; el último fue la cobranza (2026-09-21). Lo
que quedaba eran **diez lecturas en `leagues.js`** y su `ON DELETE CASCADE`.
Las lecturas eran limpieza; el `CASCADE` era la trampa, y es con lo que
conviene empezar a leer esto.

#### Borrar una liga ya no borra sus equipos

Era esta línea, desde el primer día del esquema:

```sql
league_id INTEGER REFERENCES leagues(id) ON DELETE CASCADE
```

Lo que la vuelve grave no es que borre un equipo, sino **lo que cuelga de un
equipo**: hay **13 tablas** apuntando a `teams(id)` con `ON DELETE CASCADE`, y
entre ellas están las dos que la regla 5 de `CLAUDE.md` declara inborrables
—`team_ledger_entries` y `club_ledger_entries`— más `club_members`, que es el
padrón del club. O sea que `DELETE /admin/leagues/:id` —un botón que dice
"borrar liga"— se llevaba por delante el padrón y los dos libros de dinero de
cada uno de sus equipos, **incluidos los que ya son independientes y juegan en
otras ligas**. Es el mismo daño que se le quitó a `DELETE /manage/teams/:id` el
2026-09-21, un piso más arriba y sin ninguna pregunta previa.

Ahora es `ON DELETE SET NULL`: **la liga se borra, sus equipos sobreviven y
quedan independientes**, que es exactamente lo que ya significa `league_id`
NULL desde "Equipos independientes". No hizo falta nada más para que el estado
resultante fuera coherente, y esa es la señal de que el modelo nuevo ya estaba
bien: las dos guardas que leen la columna (`guardaDeEquipo` y
`teamLeagueOwnerRequired`) ya sabían tratar un equipo sin liga, porque un
equipo puede nacer sin ella. La membresía sí desaparece con la liga, y debe:
`league_teams.league_id` sigue siendo `ON DELETE CASCADE`, que ahí es lo
correcto — la participación en una liga que ya no existe no significa nada.

**Pero hay una segunda arista, y esta columna no la tapa.** Se vio al verificar
el borrado contra los datos reales, no leyendo el código: con `SET NULL` el
equipo sobrevive y conserva su organización, su padrón y su libro de cuotas
—esos dos cuelgan solo de `teams`—, y aun así **sus movimientos del libro
liga↔equipo desaparecen igual**. No por el equipo: `team_ledger_entries` tiene
su propia llave a la liga, y también es `ON DELETE CASCADE`.

```sql
team_ledger_entries.league_id → leagues(id) ON DELETE CASCADE
```

Medido en la rama de pruebas, sobre una liga con 5 movimientos: antes del
cambio sobrevivían 0 de 5 y 0 de 1 equipos; después, 1 de 1 equipos y **0 de 5
movimientos**. O sea que `DELETE /admin/leagues/:id` —que sigue siendo un
`DELETE FROM leagues` pelón, sin una sola pregunta previa, igual que el borrado
de equipos antes del 2026-09-21— **todavía borra la cuenta liga↔equipo que la
regla 5 declara inborrable**. Lo que dejó de llevarse es el equipo entero, que
era el daño irreversible y el que alcanzaba a equipos de otras ligas.

Esa arista queda **abierta a propósito** y anotada en "Pendientes abiertos": no
es sustituir una consulta, es decidir si una liga con movimientos se puede
borrar (y entonces el esquema debe decir `RESTRICT`, y el endpoint contestar
409 con un motivo, como ya hace el de equipos) o si el borrado debe conservar
el libro sin su liga. Se deja escrito aquí para que no se lea este cambio como
si hubiera cerrado más de lo que cerró.

> La migración va con guarda (`confdeltype = 'c'`): si la restricción ya es
> `SET NULL`, no se toca. Sin eso, cada arranque tomaría un `ACCESS EXCLUSIVE`
> sobre `teams` para dejarla igual. La definición dentro del `CREATE TABLE` se
> deja como estaba, por la regla 8 — una base nueva nace con `CASCADE` y el
> `ALTER` del final la corrige en el mismo arranque.

#### Las diez lecturas, y qué contesta cada una ahora

Todas se mudaron a `league_teams`, que es la tabla que desde el 2026-09-21
contesta "¿este equipo es de esta liga?":

| Dónde | Qué leía la columna |
|---|---|
| `GET /matches/:matchId` (×2) | respaldo por nombre cuando el partido no tiene `home_team_id`/`away_team_id` |
| `GET /all-teams` | "independiente" era `league_id IS NULL` |
| `GET /:slug` | la lista de equipos de la página pública de la liga |
| `GET /categories/:categoryId/share-meta` | el logo de un equipo, buscado por nombre |
| `GET /categories/:categoryId/matches` (×2) | los logos de los dos equipos, buscados por nombre |
| `GET /:leagueId/tree` | la lista de equipos del panel de estructura |
| `GET /:leagueId/roster` y `GET /tournaments/:tournamentId/teams` | `home_league_name` |

Tres de esas filas no son un reemplazo mecánico, y vale la pena el porqué:

- **"Independiente" pasó de "no tiene columna" a "no es miembro de ninguna
  liga"** (`NOT EXISTS` sobre `league_teams`). Es la misma pregunta escrita en
  la tabla que la contesta, y la única que sigue siendo cierta cuando un equipo
  está en dos ligas. (El home dejó de preguntarla el 2026-12-29: ver "Entrar a una
  liga sin publicar no lo saca del home".)

- **`home_league_name` se quitó en vez de traducirse.** Bajo el modelo nuevo un
  equipo no tiene *una* liga de casa, así que el campo o se vuelve una lista o
  miente. Se revisó antes de decidir: **no lo pinta nadie** —ni el frontend ni
  las funciones serverless—, así que traducirlo habría sido construir una
  respuesta plural para un campo muerto. Si alguna pantalla lo llega a
  necesitar, nace plural. El tercer `home_league_name`, el de
  `GET /manage/teams/search`, se fue con esa ruta el 2026-12-29.

- **Los logos del calendario ahora se buscan por `id` y solo después por
  nombre.** `GET /categories/:categoryId/matches` unía los equipos *solo* por
  nombre, y encima acotado a la liga de la categoría: un equipo **invitado**
  desde otra liga (`tournament_teams`) nunca iba a encontrar ahí su logo,
  aunque el partido sí tuviera su `home_team_id`. Ahora es
  `COALESCE(m.home_team_id, <respaldo por nombre>)`, igual que
  `GET /matches/:matchId`, y el respaldo se acota a los miembros de la liga.
  De paso, el `LIMIT 1` del respaldo le quita casi todo el trabajo al filtro
  anti-duplicados que viene después (dos equipos con el mismo nombre en la
  misma liga abrían cada partido en dos filas) — el filtro se queda, porque
  sigue siendo la red de un dato que ya existe.

**El respaldo por nombre hoy no resuelve ni un partido**, y se midió antes de
tocarlo: de 185 partidos publicados, **uno** no tiene `home_team_id` y **uno**
no tiene `away_team_id`, y ninguno de los dos encuentra equipo por nombre — ni
por la columna vieja ni por la tabla nueva. Es andamio de cuando `home_team_id`
no existía. Se conserva igual: el día que entre un calendario por Excel sin
enlazar, es lo único que pone los logos.

#### El relleno que sostenía la tabla nueva llevaba días muerto

Esto salió al revisar los datos, no estaba anotado en ninguna parte, y es lo
más importante de este paso: **`league_teams` se estaba quedando sin filas**.

`initSchema()` traía, desde que la tabla existe, un relleno que corría en cada
arranque:

```sql
INSERT INTO league_teams (league_id, team_id)
SELECT league_id, id FROM teams
ON CONFLICT (league_id, team_id) DO NOTHING
```

Sin `WHERE league_id IS NOT NULL`. En cuanto existió el **primer equipo
independiente** —el día que `teams.league_id` se volvió opcional— esa
instrucción empezó a reventar con `null value in column "league_id" … violates
not-null constraint`, y como cada migración corre dentro de su propio
`SAVEPOINT`, **fallaba entera y en silencio**: sin error en los logs, sin
detener el arranque, y sin insertar tampoco las filas que sí eran válidas.

En la rama de pruebas eso dejó **44 equipos con `league_id` y sin membresía**.
Casi todos son basura de las suites e2e, pero el mecanismo es real y el efecto
es exactamente el que este paso no puede permitirse: mover las lecturas
públicas a `league_teams` mientras el relleno está roto es hacer desaparecer de
su liga a todo equipo al que le falte la fila.

**En producción no alcanzó a hacer daño, y se comprobó antes de desplegar**
(censo de solo lectura, 2026-09-22): **0 equipos con liga y sin membresía**. Las
cuatro ligas públicas cuadran por las dos vías —ONEFA 33/33, LFA 10/10, AFC 7/7,
OFASE 6/6— y las privadas también (NFL 32/32, LEXFA 2/2, IFAF 1/1). 92 equipos,
91 membresías, y el que falta es el único independiente, GRIZZLIES, que no debe
tener ninguna.

El porqué de la diferencia vale la pena: el relleno murió el día que se registró
GRIZZLIES, y **después de eso no se creó ningún equipo de liga en producción**.
En la rama de pruebas sí —decenas, de las suites e2e—, y por eso allá el hueco
se ve y aquí no. Producción se salvó por el orden de los hechos, no porque el
relleno funcionara.

**Y el hueco ya no se puede reabrir**, que es lo que permite quitar el relleno
sin dejar nada suelto. Solo hay dos formas de crear un equipo, y ninguna lo
produce: `POST /manage/leagues/:leagueId/teams` escribe la membresía en el
mismo momento (desde el 2026-09-21), y `POST /manage/teams` nace con
`league_id = NULL` explícito, o sea independiente. Ninguna ruta del backend
hace `UPDATE` de `teams.league_id`: se escribe al crear el equipo y nunca más.

**El relleno se quitó del arranque; no se arregló ahí.** Este proyecto ya había
aprendido esto mismo una vez, y lo tiene escrito en el propio esquema
(`config/schema/02-matches-and-leagues.js`): la migración que traducía `status = 'approved'` a
`is_public = TRUE` se quitó de `initSchema()` porque *"dejarla como un UPDATE
que corre en cada arranque volvía a publicar cualquier liga que alguien hubiera
ocultado manualmente después"*. Aquí es idéntico: arreglar el `INSERT` y
dejarlo corriendo le habría devuelto la membresía, en el siguiente despliegue,
a **todo equipo que una liga hubiera sacado de su roster a propósito** — y
"Sacar de la liga" (`DELETE /leagues/:leagueId/roster/:teamId`) es un botón que
ya existe. Habría convertido un relleno muerto en un bug vivo.

La reparación de una sola vez vive en `scripts/backfill-league-teams.mjs`, que
simula por defecto y solo escribe con `--apply` (regla 3). Lo que nazca de aquí
en adelante ya no la necesita: `POST /manage/leagues/:leagueId/teams` inserta
la membresía en el mismo momento desde el 2026-09-21.

#### Lo que todavía lee la columna, y por qué no se fue aquí

`teams.league_id` sigue existiendo y sigue escribiéndose. Lo que quedó no era
una lista de descuidos sino dos cosas distintas, y las dos ya se cerraron:

1. **Los permisos** (`middleware/ownership.js`) — cerrado el 2026-12-29. La
   columna quedó con un solo significado, "la liga que lo creó", y da permisos
   solo mientras el equipo no se entrega. Con ellos se movieron las pantallas que
   decían "la liga del equipo": "Mi panel" y Panel Admin → Organizaciones leen
   `league_teams` cuando el equipo ya se entregó. La entrega sigue preguntando por
   la columna, y así debe ser: solo la que lo creó lo entrega. Ver "Un equipo vive
   en varias ligas".
2. **El respaldo por nombre ya no la lee** (cerrado el 2026-12-02, PD-19). Al
   hacer este paso se censaron cuatro archivos más con el respaldo que tenía
   `leagues.js`, y el censo exageró: `admin.js` nunca buscó por nombre —solo usa
   la columna para decir "sin liga"— y `notifications.js` dejó de hacerlo el
   2026-09-24, al rehacer la bandeja. Quedaban dos, y ya buscan con el patrón
   de arriba —el id del partido, y por nombre entre los miembros de la liga
   solo si el partido no lo trae—:
   - **La cartelera de "Mi panel"** (`GET /board`), que no es pública como se
     anotó: pide sesión. Un equipo independiente o invitado de otra liga salía
     ahí sin logo.
   - **Los links de un equipo hacia sus partidos** (`syncTeamLinksToMatches()`,
     al guardar su ficha). "Sus partidos" eran los de la liga de la columna,
     por nombre: un equipo independiente nunca llevaba sus links a ningún
     partido, y uno invitado no los llevaba a los de la otra liga. Ahora son
     los partidos que la página del torneo le pinta a ese equipo, en la liga
     que sea. **Al día siguiente esa copia desapareció** (2026-12-03): los
     links del equipo ya no se copian a sus partidos, se leen de su ficha al
     abrir cada uno, con esa misma resolución, porque la copia borraba los
     links que la liga había puesto (ver "Cómo verlo: los links de la liga y
     los de cada equipo").

   Los dos importadores de Excel también salieron, el mismo día: buscan con la
   consulta de "Un partido y sus equipos", que pregunta primero por
   `league_teams`. Esa consulta conservó la columna como tercer camino hasta el
   2026-12-29; su lugar lo tomó la inscripción en una rama.

## Tabla de posiciones y modelo de competencia

Lo que resuelve: hasta ahora la app sabía **qué partidos se juegan**, pero no
**cómo se compite**. No había forma de decir que una liga corona campeón por
conferencia y otra tiene un solo campeón general, ni de calcular una tabla,
porque faltaba lo más básico: saber qué juegos cuentan.

### Hay un estándar de estructura, y la jerarquía ya cabía en él

Antes de inventar nada se revisó cómo lo modelan los proveedores de datos
deportivos (Sportradar, SportMonks) y el estándar abierto de la IPTC
(SportsML-G2, el que usan las agencias de noticias). Los tres convergen en:

```
Competition → Season → Stage/Phase → Group → Round → Match
```

Y SportsML resolvió explícitamente, en su versión 2.1, el mismo problema que
esta sección: **las posiciones cuelgan de cualquier nivel del árbol**
(torneo, división, fase, ronda), no de uno solo, porque los formatos reales
no caben en un nivel.

La jerarquía de la app ya coincidía casi exacto — incluso `branches`
(Varonil/Femenil) es lo que SportsML llama el *gender divider*, el nivel donde
cuelgan las posiciones generales:

| Estándar | Esta app |
|---|---|
| Competition | `leagues` |
| Season | `tournaments` (tiene `year`) |
| *(sin equivalente)* | `categories` (Juvenil/Mayor) |
| Division | `branches` ← **la unidad de competencia**: los partidos cuelgan de aquí |
| Group | `conferences` → `groups` |
| Stage/Phase | `phases` ← **esto es lo que faltaba** |
| Round | `matches.week_label` |

Lo que **no** está estandarizado es "¿dónde se corona campeón?", y no por
descuido: esas APIs son feeds de lectura, describen lo que pasó. Para una app
de gestión eso es **configuración**, y se modela declarando un título por cada
nivel donde exista uno.

### Las tres piezas nuevas

La fase resuelta es también, desde este cambio, lo que decide los **puntos de
la quiniela** (2 por acierto en fase final): antes eso se leía de `week_label`
con la lista de etiquetas escrita a mano. Se verificó renglón por renglón
contra el concurso en curso (mismo resultado exacto), y ahora una liga que
llame "Liguilla" a su fase final también reparte los 2 puntos, cosa que antes
no pasaba porque su etiqueta no estaba en la lista.

**1. `phases` — qué se está jugando, y con qué sistema.** Cuelga de la rama.
Sin esto no hay tabla posible: sumaría playoffs y amistosos junto con la
temporada regular.

Cada fase declara su **sistema de competencia** por su nombre real, que es un
concepto que **no le pertenece a ningún deporte** — el mismo todos-contra-todos
lo usa la LFA, la Champions y un torneo de ajedrez:

| `type` | Qué es |
|---|---|
| `round_robin` | Todos contra todos — cada uno enfrenta a los demás una vez |
| `double_round_robin` | Todos contra todos, ida y vuelta |
| `groups` | Fase de grupos — todos contra todos dentro de cada grupo |
| `swiss` | Sistema suizo — nadie queda eliminado, cada ronda empareja registros parecidos |
| `single_elimination` | Eliminación directa — el que pierde queda fuera |
| `double_elimination` | Eliminación doble — hacen falta dos derrotas |
| `series` | Serie — el cruce se decide al mejor de varios juegos |
| `exhibition` | Amistoso o pretemporada |

Que una fase **cuente para la tabla** es una pregunta aparte
(`counts_for_standings`), y a propósito: no se deduce del sistema. Hay ligas
donde el repechaje suma a la tabla general y otras donde no. La primera
versión de esto los tenía mezclados en un solo campo (`regular` describía las
dos cosas a la vez), lo que obligaba al formato a mentir para decir si contaba.

Ese dato **ya existía**, pero como texto libre dentro de `week_label`
(`'PLAYOFF'`, `'SEMIFINAL'`, `'FINAL'`, `'SCRIMMAGE'`), con la lista repetida
a mano en `utils/scoring.js` y en `MatchForm.jsx`. Servía para pintar una
etiqueta; no alcanza para calcular. `matches.phase_id` es **nullable para
siempre**: si está en NULL, la fase se deriva de `week_label`. Mismo patrón
que `matchScope.js` — se resuelve **al leer**, nadie migra nada, y las ligas
que ya tienen temporada capturada tienen su tabla bien desde el primer día.
Vive en `backend/src/utils/matchPhase.js`.

**2. `titles` — a qué nivel se corona campeón.** Dos columnas bastan:

```
titles(branch_id, name, scope, decided_by, phase_id)
  scope       ∈ branch | conference | group
  decided_by  ∈ standings | match
```

Los tres formatos que había que representar, sin un solo caso especial:

- **NFL** → 3 filas: `(group, standings)` campeón de división · `(conference, match)` final de conferencia · `(branch, match)` Super Bowl.
- **ONEFA Liga Mayor** → 2 filas `(conference, match)`, una por conferencia, y **ninguna con `scope='branch'`**. Esa ausencia *es* la representación de "no hay juegos interconferencia": no hay campeón general porque nadie declaró ese título, y la tabla general tampoco se dibuja.
- **LFA** → 1 fila: `(branch, match)`.

El campeón **no se guarda**: se deriva al leer (primer lugar de la tabla, o
ganador del último partido terminado de esa fase dentro de ese alcance).
`title_overrides` guarda solo la excepción — "el campeón es este otro aunque
los números digan otra cosa" (sorteo, sanción, título compartido) — igual que
`matches.conference_override_id`.

**3. Configuración de la tabla, por rama.** `standings_levels` (en qué niveles
se publica tabla), `tiebreakers` (la lista ordenada de criterios),
`tiebreaker_mode` y el sistema de puntos opcional.

### Los desempates: cada criterio es un par (métrica, universo)

Revisando los reglamentos reales (NFL, FIFA, UEFA, FIBA) resulta que todos se
escriben con las mismas piezas. Cada criterio es una **métrica** (ganados, %
de ganados, puntos, diferencia, anotados, recibidos) medida sobre un
**universo**:

| Universo | Qué partidos |
|---|---|
| `all` | todos los del equipo en la rama |
| `head_to_head` | solo los jugados **entre los equipos empatados** |
| `scope` | solo dentro de su grupo/conferencia |
| `common` | rivales que **todos** los empatados enfrentaron |

Con esos dos ejes se arma cualquier reglamento sin escribir código nuevo, y la
diferencia de fondo entre ligas — la que en México se dice "diferencia
particular vs general" — es solo **en qué posición de la lista va el
head-to-head**.

**Por eso la lista es configurable por rama, y por eso los preconfigurados se
nombran por lo que hacen y no por un deporte.** ONEFA y la NFL juegan el mismo
deporte y ordenan distinto: ONEFA por **juegos ganados**, la NFL por
**porcentaje**. Llamarle "el de americano" a cualquiera de los dos sería falso
además de inútil para quien lo configura. Los cinco puntos de partida son:

| Preconfigurado | Orden |
|---|---|
| **Por juegos ganados** (default) | ganados → entre sí → diferencia de puntos → anotados |
| **Por porcentaje de ganados** | % ganados → entre sí → dentro del grupo → rivales en común → diferencia → anotados |
| **Por puntos de tabla** | puntos (3-1-0) → entre sí (pts, dif, anotados) → diferencia → anotados |
| **Entre sí, hasta agotarlo** | ganados → entre sí (ganados, dif, anotados) → diferencia → anotados |
| **Le ganó a todos, o menos puntos en contra** | ganados → entre sí → goal average, con el modo `dominant_or_points_against` (ver abajo) |

El criterio que hace posible ese orden es `h2h_wins` ("entre sí — juegos
ganados"): si los empatados no se enfrentaron, no separa a nadie y deja pasar
al siguiente, que es exactamente lo que pide el reglamento. Con tres o más
empatados esa regla se aplica par por par — ver "El entre sí con tres o más:
nadie queda arriba de un empatado que le ganó", abajo.

Por ganados, un 4-0 y un 4-2 están empatados en el primer criterio: los separa
el juego entre ellos o, si no jugaron, la diferencia. Las derrotas no entran.
Para ONEFA se confirmó así el 2026-10-13, aunque a media temporada, con
semanas de descanso, eso deje a un invicto empatado con uno que ya perdió dos.

El default es **por juegos ganados** porque es el orden más común en las
ligas de esta app —ganados, luego el juego entre ellos, y si no se
enfrentaron, diferencia de puntos— y porque "ganó más juegos" se entiende sin
explicación. Una liga cuyos equipos no jueguen el mismo número de partidos
cambia a porcentaje en un clic: con 3-1 contra 2-0, por ganados va arriba el
de 3-1 y por porcentaje el de 2-0. Hay una prueba que fija esa diferencia.

Hasta el 2026-10-25 este README decía que ese default era "literalmente el
reglamento de ONEFA". No lo es: el reglamento 2024 (arts. 12 y 13) no usa la
diferencia de puntos y resuelve distinto el empate de dos que el de tres o
más. Tiene su propio preconfigurado, ver "Le ganó a todos o, si no, menos
puntos en contra", abajo.

**El empate de tres o más es donde casi toda implementación casera falla.**
Ordenar tres empatados de corrido no da lo que dice el reglamento. Los
reglamentos que se molestan en especificarlo (FIBA y FIFA lo escriben con
todas sus letras) coinciden: se arma una sub-clasificación solo entre los
empatados y, en cuanto uno se separa, se **reinicia desde el primer criterio**
con los que quedan — porque al salir un equipo, el universo "entre sí" ya son otros
partidos. NFL lo hace al revés (elimina primero y sigue de largo), así que hay
dos modos: `restart` y `sequential`. No es cosmético: dan órdenes distintos
sobre los mismos partidos, y hay una prueba que lo demuestra con el mismo
juego de datos.

### El "entre sí" con tres o más: nadie queda arriba de un empatado que le ganó

Es la regla de fondo para cualquier liga, decidida por Alfredo el 2026-10-13.

**El problema.** La sub-clasificación de FIBA y FIFA da por hecho que los
empatados jugaron todos contra todos —en un grupo de cuatro siempre pasa—,
pero en una conferencia de 14 o 18 equipos con seis o siete juegos casi nunca
pasa. Contar las victorias "entre sí" de un grupo que no se enfrentó completo
premia al que tuvo el juego y castiga al que no: el que no jugó queda en 0,
como si hubiera perdido. En 14 Grandes, Leones UAMN (4-2, +7) quedaba arriba
de Borregos MTY (4-0, +125) y de Tigres (4-0, +80) solo porque le había ganado
28-17 a Borregos GDL, el único juego entre los cuatro empatados. A MTY y a
Tigres nunca los enfrentó.

**La regla** es la de dos empatados aplicada par por par: si se enfrentaron,
manda ese juego; si no, la diferencia de puntos. Con tres o más:

- **Si jugaron todos contra todos**, el "entre sí" es una mini-liga entre
  ellos, como en FIBA y FIFA: cuenta quién ganó más juegos entre los
  empatados.
- **Si no**, no hay mini-liga que calcular, pero sí quién le ganó a quién.
  **Solo puede ir primero quien no haya perdido con ninguno de los que siguen
  empatados**, y entre esos decide el criterio siguiente (la diferencia). Sale
  ese, y los demás vuelven a empezar desde el primer criterio como un empate
  nuevo.
- Un juego que terminó empatado cuenta como enfrentados, pero no ordena a
  nadie: entre esos dos decide la diferencia.

En el ejemplo, GDL no puede ir primero porque UAMN le ganó. De los otros tres,
MTY tiene la mejor diferencia y sale; después Tigres; y entre UAMN y GDL
decide el 28-17.

La primera versión de la regla, del mismo día, solo saltaba el "entre sí" y
dejaba que la diferencia decidiera. Alfredo encontró el hueco en 14 Grandes,
con 2 ganados: Borregos CCM (2-4, 0) le ganó 27-24 a Borregos CEM (2-4, +13),
pero la diferencia sacaba a CEM de un grupo de cuatro antes de que quedara a
solas con CCM, y CEM terminaba arriba de quien le ganó. Ahora CEM no puede ir
primero mientras CCM siga empatado con él.

**La consecuencia, aceptada a propósito: las victorias se encadenan.** Si A
le ganó a B y B le ganó a C, A queda arriba de C aunque nunca hayan jugado y C
tenga mejor diferencia: C no puede subir arriba de B, ni B arriba de A. Para
que C quedara arriba de A habría que contradecir uno de los dos juegos, y el
reglamento pone el juego entre ellos antes que la diferencia.

**Lo que ninguna regla resuelve: un círculo.** Si A le ganó a B, B a C y C a
A, todos perdieron con alguien y siempre queda contradicho al menos un juego.
Por eso una derrota dentro de un círculo no le quita a nadie la posibilidad de
ir primero: decide la diferencia, y en cuanto sale uno, el círculo se rompe y
vuelven a mandar los juegos. Se contradice uno solo, el inevitable. Es lo que
pasa en Nacional y en Bajío con Red Wolves, ULM y Cardinals.

**Por qué uno a la vez.** Si la diferencia sacara a todos de golpe, dos que
sí jugaron entre ellos quedarían ordenados por la diferencia sin que nadie
mirara su juego. Es lo que el modo `restart` siempre dijo hacer —"al separarse
uno, se vuelve al primer criterio"—, aunque hasta el 2026-10-13 el código
separaba a todos de una vez y solo reiniciaba a los que seguían atados. Ese es
el procedimiento de FIFA, y es en lo único que la app se aparta de él: en un
grupo de fútbol, que siempre se enfrentó completo, FIFA deja el orden de la
mini-liga aunque después dos de ellos tengan un resultado directo al revés.

**El modo `sequential` solo cambia en que el "entre sí" se salta si no todos
se enfrentaron.** Como nunca regresa a un criterio anterior, no tiene cómo
separar uno a la vez ni aplicar quién puede ir primero.

**Se descartó** decidir cada par por separado y ordenar por quién gana más
comparaciones: no es una forma en que se escriba un reglamento, no se puede
explicar renglón por renglón, y en el triángulo de Nacional contradice dos
juegos en vez de uno.

### Le ganó a todos o, si no, menos puntos en contra

Es el reglamento de ONEFA 2024 (arts. 12 y 13), y no cabe en `restart` ni en
`sequential`, así que es un **tercer modo de empate múltiple**:
`dominant_or_points_against`. La lista de criterios es `ganados → entre sí →
goal average`, y el modo decide qué pasa cuando empatan tres o más:

- **Dos empatados**: manda el juego entre ellos; si no se enfrentaron o
  quedaron parejos, el **goal average** (art. 13).
- **Tres o más, y uno le ganó en la cancha a cada uno de los demás**: va
  primero, y los que quedan se ordenan con la misma regla —quién le ganó a
  todos los que siguen, y con dos, el juego entre ellos— "hasta agotar".
- **Tres o más, y nadie le ganó a todos**: el grupo entero se ordena por
  **menos puntos en contra de toda la temporada**, de una vez.
- Lo que siga empatado en cualquiera de las dos vías: **goal average**; y si
  aun así no se separan, queda marcado como empate sin resolver.

**La vía elegida se queda.** El reglamento lo dice dos veces ("no podrán
tomarse criterio distinto", "prevalece el criterio de menos puntos en
contra"): si el grupo se ordenó por puntos en contra, dos de ellos que sí
jugaron entre sí **no** se reordenan por ese juego. Es exactamente lo que el
modo `restart` haría mal —al separarse uno volvería a preguntar el entre sí—,
y por eso no se resolvió con un criterio más en la lista.

**"Le ganó a todos" es en la cancha.** Si el mejor del grupo no jugó contra
uno de los empatados, no le ganó a todos y el grupo va a puntos en contra —
decidido por Alfredo el 2026-10-25. Es más estricto que la regla general
("nadie queda arriba de un empatado que le ganó", abajo), que deja ir primero
a quien no perdió con nadie aunque no haya jugado con todos.

**Puntos en contra son los de toda la temporada**, no solo los de los juegos
entre los empatados: el artículo no dice "entre sí" (2026-10-25).

**Goal average** es puntos a favor ÷ puntos en contra, sobre toda la
temporada. Con 0 en contra, quien anotó algo va por encima de cualquier
cociente (vale infinito) y quien no anotó ni recibió vale 0. Está en el
catálogo como criterio normal (`goal_average`), así que cualquier liga lo
puede usar en otro orden.

**La columna AVG (2026-10-25).** Una tabla cuyo reglamento usa el goal average
lo enseña, en pantalla y en la imagen para compartir, entre DIF y la racha. Lo
pidió Alfredo: si el average decide un empate, quien lee la tabla tiene que
poder verlo. En una tabla cuyo reglamento no lo usa no aparece, por lo mismo
que "EN CONF." no aparece en la tabla general: una columna que no ordena nada
es ruido, y en el teléfono cada columna cuesta.

- **Cuándo**: si la lista de criterios de **esa tabla** (la de la rama, o la
  propia de su nivel) incluye `goal_average`. En ONEFA aparece en cuanto se
  aplica el Modo ONEFA.
- **Cómo se escribe**: con tres decimales, como el porcentaje: `2.345`,
  `0.103`, `10.357`. Con 0 en contra y algo a favor se escribe `∞`, que es como
  lo ordena el reglamento (arriba de cualquier cociente); sin puntos a favor ni
  en contra, `—`.
- **De dónde sale**: cada renglón de la tabla trae `goal_average` desde el
  backend, como trae `win_pct`. Va en `null` cuando el cociente no existe
  (0 en contra), porque JSON no lleva infinito; el `∞` lo pone quien la pinta.
- **En el teléfono se ve**, a diferencia de PF y PC: es la cifra que decide.
  Cuesta unos 50 px: medido con los datos de ONEFA, sus tablas de conferencia
  y de grupo ya se deslizaban de lado sin AVG (351 a 393 px en pantallas de
  271 a 323), y con AVG llegan a 398–447. Ese problema era PD-36, no de esta
  columna; desde el 2026-12-06 una tabla así esconde en el teléfono JJ, su récord
  de conferencia o grupo y Racha (ver "Decisiones que parecen detalles y no lo
  son").
- **En la imagen para compartir cabe sin recortar a nadie.** Hasta el 2026-11-05
  se hizo a mano, angostando PF, PC y DIF 6 px cada una; ahora cada columna mide lo
  que ocupa su cifra más ancha (ver "La imagen para compartir" en esta sección), y
  un "10.357" ya no le cuesta nada a una tabla que no lo trae.

### Dos criterios de "rivales en común", y por qué no es un parámetro

El umbral de muestra mínima **no es una propiedad del criterio, sino del
empate que resuelve**. En el reglamento del que se tomó (NFL) el mismo
criterio va de las dos formas: entre equipos de la misma división, que
comparten casi todo el calendario, **sin mínimo**; entre equipos de divisiones
distintas, que pueden compartir dos rivales, **mínimo cuatro**, para no decidir
un campeonato sobre ruido.

Por eso van como **dos criterios** en el catálogo (`common_win_pct` y
`common_win_pct_min4`) y no como un número configurable: la lista de desempates sigue siendo un arreglo de nombres —
simple de guardar, de mandar y de reordenar en pantalla — y la elección queda
escrita y auditable en vez de deducida por el código a espaldas de quien
configura. Hay dos pruebas con los **mismos partidos** donde cada variante da
un ganador distinto; ese par es la demostración de que el umbral tenía que ser
una decisión y no un número nuestro.

### Un reglamento por nivel de tabla

Una competencia con estructura no usa el mismo reglamento para todas sus
tablas. El caso que lo obliga: en la NFL el empate **dentro de una división** y
el empate por un **wild card** no se resuelven igual — no cambia solo el
umbral, cambia el orden completo:

| | División | Wild card |
|---|---|---|
| 1 | entre sí | entre sí (si aplica) |
| 2 | récord de división | **récord de conferencia** |
| 3 | rivales en común | rivales en común (mínimo 4) |

Con una sola lista por rama, una de las dos tablas sale mal por construcción.
`branches.tiebreakers_by_level` es un mapa opcional `{ nivel: { tiebreakers[],
multi_team_mode } }`; el nivel que no aparezca hereda el reglamento de la rama.

Es **opcional a propósito**: las ligas de una sola tabla —la enorme mayoría—
no se enteran de que existe, porque el selector de nivel solo aparece cuando la
rama publica más de una. Y al separar un nivel, arranca con una **copia** del
heredado en vez de una lista vacía, para que se edite desde donde ya estaba.

### El récord es el de toda la temporada, en cualquier tabla

La tabla de un grupo cuenta **todos** los juegos de cada equipo, también los
que jugó contra equipos de otros grupos, y lo mismo la de una conferencia. Lo
decidió Alfredo el 2026-10-25, con la Nacional de ONEFA como caso: sus grupos
Norte, Bajío y Centro juegan entre sí, y esos juegos cuentan en la tabla de
cada grupo. Es como la NFL ordena una división: el récord general manda, y el
de división va aparte.

- **La columna Grupo / Conf.** (`scope_record`) es la que muestra el récord
  **dentro** de esa tabla. Antes era igual al récord general, porque la tabla
  solo veía esos juegos.
- **Lo que no cuenta sigue sin contar**: un juego contra un equipo que no está
  inscrito en la rama, y un amistoso. Un invitado que sí está inscrito pero no
  tiene conferencia —Whittier, en ONEFA— cuenta como cualquiera, salvo que su
  juego sea amistoso; el suyo está capturado como SCRIMMAGE.
- **Los desempates miden sobre el récord completo.** "Puntos en contra" y el
  goal average son de toda la temporada (lo que se decidió para ONEFA); "entre
  sí" sigue siendo solo entre los empatados, "dentro del grupo/conferencia"
  solo dentro de la tabla, y "rivales en común" ahora ve rivales de otros
  grupos, como en la NFL.
- `computeStandings()` recibe `eligibleTeamIds` (los inscritos en la rama).
  Sin él, solo cuentan los equipos de la tabla, que es lo que hacía antes, y
  así las pruebas de un grupo aislado siguen igual.

### Clasificación: quién avanza (otra cosa que el desempate)

`phase_qualifications` responde "grupos de 4, pasa el primero de cada uno", el
wild card de NFL, o los mejores terceros del Mundial:

```
phase_qualifications(phase_id, conference_id, from_scope, top_n, plus_best_n, of_rank,
                     cross_tiebreakers, target_phase_id)
```

`top_n` sale de **cada** tabla del alcance; `plus_best_n` compara entre sí a
los que quedaron en el **mismo lugar** de tablas distintas. Esa segunda parte
compara equipos que quizá nunca jugaron entre sí, así que no puede usar "entre
sí" y aplica criterios generales — que es exactamente por qué FIFA cambia de
reglamento al rankear terceros lugares. Esos criterios van en
`cross_tiebreakers` (solo criterios de universo general); en NULL son % de
ganados → diferencia → anotados. En el panel se configuran por fase el
alcance, `top_n` y los lugares extra; `cross_tiebreakers` hoy solo lo pone el
Modo ONEFA, y el panel lo muestra y lo conserva al editar la regla.

**Una regla por conferencia (2026-10-25).** `conference_id` dice que la regla
vale solo para las tablas de esa conferencia: la de la conferencia misma y las
de sus grupos. El caso que lo obliga es ONEFA: de la misma temporada regular,
14 Grandes clasifica a los 8 primeros de su tabla y Nacional a los 2 primeros
de cada grupo más los 2 mejores terceros. Con una sola regla por fase, la de
"8 de la conferencia" pintaba la barra también en la tabla de Nacional. La
precedencia es la de siempre: **la regla de una conferencia manda en ella, y
la que no tiene conferencia vale para las que no tienen la suya.** Una tabla
general solo ve las reglas sin conferencia. Los lugares extra se reparten
solo entre las tablas donde aplica esa regla: los terceros de Nacional no
compiten con nadie de 14 Grandes.

### Modo ONEFA

Un botón en Competencia (la ventana de una rama) que deja la rama configurada como juega ONEFA. Lo
pidió Alfredo el 2026-10-25, y **solo aparece en la liga ONEFA**: se reconoce
por su id (13), no por el nombre ni el slug, que la liga puede editar. El
backend lo vuelve a revisar al aplicar; esconder el botón no basta.

**Por qué este sí lleva el nombre de una liga**, cuando los preconfigurados
de desempate se nombran por lo que hacen: un preconfigurado es un reglamento
suelto que cualquier liga puede usar ("Le ganó a todos, o menos puntos en
contra"); esto es la plantilla de una competencia completa —fases, tablas,
desempate, quién clasifica y campeón— de una liga en particular.

Lo que aplica, según el formato 2026 que pasó Alfredo (Claro Sports). Ese
formato reemplaza al art. 14 del reglamento 2024, que solo llevaba
semifinales 1º–4º y 2º–3º:

| | |
|---|---|
| Tablas | Por conferencia y, si la rama tiene grupos, por grupo. Sin tabla general: no hay juegos entre conferencias |
| Desempate | "Le ganó a todos, o menos puntos en contra" (ganados → entre sí → goal average) |
| Fases | Temporada regular (cuenta) · Cuartos de final · Semifinales · Final (eliminación directa, no cuentan) |
| Clasificación | Por conferencia, a elegir en pantalla: **los 8 primeros de la tabla de la conferencia** (14 Grandes) o **los 2 primeros de cada grupo + los 2 mejores terceros** (Nacional). Los terceros se comparan por % de ganados y luego por goal average (decidido el 2026-10-25; el reglamento no lo dice) |
| Título | "Campeón de conferencia": lo gana el ganador del partido de la Final, uno por conferencia |

- **Por default**, una conferencia con tres grupos va a "2 por grupo + 2
  mejores terceros" y cualquier otra a "8 de la tabla". Es la estructura que
  tiene hoy ONEFA. Si 14 Grandes tuviera sus grupos pares y nones dados de
  alta, se cambia en pantalla antes de aplicar.
- **Solo se aplica sobre una rama sin fases ni títulos.** Si ya tiene, el
  botón lo dice y no toca nada: borrar una fase le quita la fase a sus
  partidos y borrar un título se lleva sus campeones a mano. Todo va en una
  sola sentencia: o queda completo, o no queda nada.
- **No le asigna fase a ningún partido.** La temporada regular sigue
  deduciéndose de la jornada, así que el puntaje de la quiniela no se mueve.
  Pero al capturar cuartos, semifinales y final **hay que elegir su fase** en
  el partido: el campeón sale del partido de la fase Final, y uno que solo
  dice "FINAL" en la jornada no tiene fase propia.
- **La siembra y los cruces no los escribe:** se calculan al leer, en el
  bracket de los playoffs (ver "El bracket de los playoffs", abajo). Antes del
  2026-11-01 no existían y estaban en `docs/PENDIENTES.md` (PD-40).

### El candado de migración: de sesión a transacción

Hallazgo que salió probando esto, y que no tiene que ver con posiciones:
`initSchema()` protegía las migraciones con `pg_advisory_lock()`, que vive en
la **sesión**. Eso es incompatible con el endpoint que usa la app: la cadena de
conexión apunta al **pooler** de Neon (PgBouncer en modo transacción), donde
"sesión" no significa una conexión propia — el pooler reparte conexiones de
servidor entre clientes al terminar cada transacción.

No es teórico: se encontró una conexión **ociosa, atendiendo consultas normales
de la app, con el candado de migración puesto**. La siguiente migración se
habría quedado esperando para siempre, y con ella el arranque del servidor —
un despliegue que nunca termina de levantar, sin error que lo explique.

Ahora usa `pg_advisory_xact_lock()`, que se suelta solo al terminar la
transacción pase lo que pase (commit, rollback, o que se caiga el proceso), y
el pooler mantiene la misma conexión de servidor mientras dura. Para no perder
la tolerancia a fallos de antes —una migración que ya se había aplicado no
detiene el arranque— cada instrucción se deshace sola si falla; sin eso,
dentro de una transacción la primera que fallara abortaría todas las
siguientes. Corriéndolo dos veces seguidas no queda ningún candado colgado.

### Los 300 pasos, en un viaje

Hasta el 2026-12-31 cada paso del esquema era un viaje de ida y vuelta a la base.
Con ~150 costaban 9 s; ya eran 300, y en Render tardaban **18.8 s** de los ~40 que
tarda en despertar (`PD-03`). Casi todo era espera: la base los corre en menos de un
segundo.

Ahora `run()` solo junta los pasos y viajan en un mensaje. Los corre uno por uno una
función temporal que vive en la base mientras dura la transacción (`CORRER_PASOS`, en
`config/db.js`), y que regresa solo los que fallaron. Medido contra
`desarrollo-local`: de 12.6 s a 0.6.

- **Un paso roto pierde solo ese paso**, igual que antes. Se comprobó corriendo el
  código de antes y el nuevo con las mismas siete fallas a propósito —sintaxis, un
  dato repetido, un paso de dos instrucciones donde falla la segunda, y otras—: los
  dos dicen lo mismo de cada una y dejan el mismo esquema.
- **Un paso ya no puede preguntarle nada a la base para decidir el siguiente**, porque
  al armarlos todavía no se ha corrido ninguno. Ninguno lo hacía; si hace falta, la
  decisión va dentro de su SQL.
- **Las tablas se quedan bloqueadas mucho menos.** Un `ALTER TABLE` aparta la tabla
  hasta que termina la transacción, aunque no cambie nada. Si el servidor de antes
  sigue atendiendo mientras arranca el nuevo, que es lo que pasa en un despliegue, sus
  consultas esperaban a que acabaran los 300: una de `teams` esperó 12.3 s, y ahora
  0.3. Es muy probable que de ahí salieran los 500 de levantar un segundo backend
  (ver "Cómo correrlo en local"). La regla de no levantarlo sigue igual.

### El esquema, por partes

Hasta el 2026-12-31 todo vivía en `config/db.js`: 2,845 líneas, de las que 2,580
eran el esquema (`PD-28`). Ahora `db.js` tiene menos de 300 y se queda con la
conexión, el candado contra producción y **cómo** se corren los pasos; **qué** se corre está en once
archivos de `config/schema/`, y `schema/index.js` dice en qué orden.

**Van en el orden en que se fueron creando, no ordenados por tabla.** Juntar todo lo
de `teams` en un archivo se leería mejor y no funciona: una columna que apunta a
`organizations` no puede correr antes de que esa tabla exista, y la base de
producción se armó en este orden. Por eso van numerados, y por eso una tabla puede
nacer en un archivo y recibir columnas en otro: para verla completa se busca su
nombre en la carpeta.

**Una migración nueva** va al final del último archivo, o en uno nuevo con el número
que sigue, que se agrega al final de `schema/index.js`. Un archivo que nadie agregó a
esa lista no daría error: sus tablas no existirían, y el servidor arrancaría igual.
Lo cuida `tests/unit/esquema.test.mjs`, que también revisa que ningún paso use una
tabla que todavía no existe.

**Lo que no se hizo es congelar los pasos viejos** en un esquema base para no
correrlos cada vez. Se pensó para que el arranque tardara menos, y desde que viajan
juntos ya no hace falta. Además tenía un costo: los `CHECK` de roles se rehacen en cada
arranque con la lista de `utils/orgRoles.js`, así que congelados rechazarían un rol
nuevo.

### Cuando falla un paso del arranque

Que una migración falle no detiene el arranque, y eso está bien. Lo que estaba
mal es que nadie se enteraba: el error se tiraba sin escribirlo en ningún lado.
Así estuvo días muerto el relleno de `league_teams` (ver "El relleno que
sostenía la tabla nueva llevaba días muerto"). Desde el 2026-12-31 (PD-62)
**llega un correo de Sentry**.

**Por qué un correo, y no el log ni el Panel Admin.** A los otros dos hay que
entrar para enterarse, y nadie entra si no sospecha algo. El correo lo manda
Sentry y no CFBAMX, así que no depende de Resend (PD-38).

**Qué avisa**, siempre en un solo aviso por arranque:

- *Falló un paso*, o cuántos: cuál y por qué. La app sigue arrancando.
- *La API no arrancó*: el servidor se apagó. Antes tampoco llegaba a Sentry.
- *No se guardó ningún paso*: no debería pasar nunca; se revisa porque Postgres
  contesta `ROLLBACK` a un `COMMIT` sin marcar error.

**Qué no avisa:**

- **Lo que falla siempre y no importa.** Son dos pasos, y lo dicen ahí mismo:
  `run(sql, { seEspera: '42P07' })`, con su código de Postgres y el motivo al
  lado. Con otro código, ese paso sí avisa.
- **La misma falla otra vez.** Render arranca varias veces al día. Sentry junta
  los avisos con la misma huella, que sale de qué falló: la misma falla escribe
  una vez y una distinta vuelve a escribir.
- **Lo que no sea Render** (`RENDER=true`, que Render pone solo). El `.env` local
  también trae `SENTRY_DSN`, y cada suite habría mandado correos. En local la
  falla sale en la terminal.

**No salen datos de nadie.** El `detail` de Postgres nunca se manda: en el índice
del padrón trae el CURP repetido. Y los errores de "dato inválido", que citan el
dato en el propio mensaje, se dicen sin citarlo.

**Un error de sintaxis se llevaba más que su paso.** Lo encontró correr esto, no
leerlo. El `SAVEPOINT` de cada paso iba en el mismo mensaje que el paso, y
Postgres revisa la sintaxis del mensaje entero antes de correrlo: con un error de
sintaxis no se creaba, el regreso se iba hasta el de alguna falla anterior —o a
ninguno— y se deshacían en silencio pasos que ya habían salido bien. En una base
vacía, un solo error de sintaxis dejaba 308 de las 1,419 piezas del esquema
(columnas, restricciones e índices), y el servidor arrancaba. Ahora la base revisa
cada paso hasta que le toca, y un error de sintaxis pierde solo el suyo.

**Para comprobar que el correo llega**: `node scripts/probar-aviso-de-arranque.mjs`,
desde `backend/`, enseña qué mandaría, y con `--confirm` manda una falla de
mentira. Si dice que Sentry la aceptó y el correo no llega, lo que falta está en
las alertas de Sentry, no en el código. En una base **vacía**, el primer arranque
avisa de un paso (`tickets_url` todavía no existe); el segundo, ya no.

### Dónde vive

```
backend/src/utils/standings.js        El catálogo de criterios, los reglamentos
                                      preconfigurados y el motor de ordenamiento.
                                      Función PURA, sin base de datos: por eso se
                                      puede probar caso por caso con node --test.
backend/src/utils/matchPhase.js       De dónde sale la fase de un partido
                                      (phase_id, o derivada de week_label).
backend/src/utils/branchStandings.js  Junta la base con el motor: arma todas las
                                      tablas de una rama, resuelve los campeones y
                                      le pasa al bracket sus datos.
backend/src/utils/bracket.js          El bracket de los playoffs: siembra, cruces,
                                      quién avanza y cuándo aparece. PURO.
backend/tests/unit/standings.test.mjs 16 pruebas, casi todas del reglamento de
                                      desempates (que es donde está el riesgo).
backend/tests/unit/bracket.test.mjs   La siembra con los datos reales de la
                                      Nacional, el reacomodo y lo capturado.
backend/scripts/verify-standings.mjs  Verificación de SOLO LECTURA contra la base
                                      real: revisa estructura e imprime la tabla ya
                                      calculada, para comparar con lo que la liga
                                      tiene a mano. No escribe nada.
frontend/src/components/
  StandingsTable.jsx                  Una tabla.
  StandingsView.jsx                   Campeones + pestañas por nivel + tablas.
  StandingsImageButton.jsx            "Generar imagen" de una tabla (publicación / historia).
  BracketView.jsx                     El bracket: en espejo en la computadora, por
                                      rondas en el teléfono, con su "Generar imagen".
  CompetitionModelModal.jsx           El panel: Fases · Formato · Títulos · Vista previa.
frontend/src/utils/
  standingsFormat.js                  Cómo se escribe cada cifra y qué columnas lleva la
                                      imagen. PURO: lo comparten la tabla y la imagen.
  standingsShareCard.js               El dibujo de la imagen (canvas 2D, en el navegador):
                                      una cancha de pie, con piezas de shareCardField.js.
  shareCardField.js                   La cancha de pie y la tabla que va sobre ella: cómo
                                      se acomodan cifras, nombres y columnas, y su
                                      geometría. La comparten la tabla y el ranking.
  bracketFormat.js                    Qué va en cada lado del espejo y cómo se escribe
                                      cada cruce. PURO: lo comparten la página y la imagen.
  bracketShareCard.js                 El dibujo de la imagen del bracket: un bracket
                                      clásico sobre la misma cancha de pie.
```

### Endpoints

| Método | Ruta | Para qué |
|---|---|---|
| GET | `/api/leagues/branches/:branchId/standings` | Público. Tabla de una rama (solo si la liga está publicada) |
| GET | `/api/manage/branches/:branchId/standings` | La misma, con la configuración, para el panel. Trae también `brackets`, incluidos los que todavía no se publican |
| GET | `/api/leagues/branches/:branchId/bracket` | Público. Los brackets de la rama que ya se ven: su conferencia terminó la temporada regular o ya empezó sus playoffs |
| GET | `/api/manage/standings-catalog` | Criterios, reglamentos preconfigurados y tipos de fase |
| PUT | `/api/manage/branches/:branchId/standings-config` | Niveles, desempates, modo, sistema de puntos y el reglamento por nivel |
| GET POST | `/api/manage/branches/:branchId/phases` | Fases de la rama. El GET devuelve `{ phases, week_labels }`: las jornadas con partidos sin fase, para poder adoptarlas |
| PUT DELETE | `/api/manage/phases/:phaseId` | Editar/borrar fase |
| PUT DELETE | `/api/manage/phases/:phaseId/qualification` | Quién clasifica desde esa fase |
| GET POST | `/api/manage/branches/:branchId/titles` | Títulos de la rama |
| PUT DELETE | `/api/manage/titles/:titleId` | Editar/borrar título |
| PUT DELETE | `/api/manage/titles/:titleId/winner` | Campeón a mano (la excepción) |

La tabla pública va como endpoint **aparte** y no dentro del payload del
torneo a propósito: solo hace falta cuando alguien abre esa pestaña, y
calcularla en cada carga del calendario le costaría a todos los visitantes un
trabajo que casi ninguno pidió.

### Decisiones que parecen detalles y no lo son

- **Un partido "finalizado" sin marcador no cuenta.** El atajo obvio
  (`Number.isFinite(Number(x))`) no sirve: `Number(null)` es `0`, así que un
  partido sin capturar entraría a la tabla como un 0-0 inventado, regalándole
  un empate a los dos equipos. Lo encontró una prueba.
- **Un juego contra alguien que no está inscrito en la rama se ignora.** Un
  amistoso contra un invitado de fuera no puede alterar el récord dentro de la
  competencia. Un juego contra otro grupo de la misma rama sí cuenta (ver "El
  récord es el de toda la temporada, en cualquier tabla").
- **Un equipo sin partidos queda arriba del que ya perdió.** Los dos van a 0%,
  y en diferencia de puntos el que no jugó está en 0 contra el −10 del que
  perdió. Es la aplicación literal del reglamento, no un caso especial: quien
  no ha jugado tampoco ha perdido.
- **Un empate que el reglamento no resolvió se marca en la tabla** en vez de
  quedarse con el orden que salió. Y un título cuyo primer lugar sigue
  empatado **no corona a nadie**: sería inventar un campeón a partir del orden
  de un array.
- **Borrar una fase no borra sus partidos**: quedan con `phase_id` en NULL y
  su fase vuelve a derivarse de `week_label`.
- **Los tres valores del sistema de puntos van juntos o no van.** Dejar
  `points_win` puesto y `points_draw` en NULL daría una tabla sumada con un
  reglamento a medias.
- **En el teléfono la tabla cabe sin deslizar desde 360 px, y para eso esconde
  columnas.** Siempre se van el escudo, PF y PC (DIF resume a las dos). Las ocho
  de base que quedan —#, Equipo, JJ, G, P, %, DIF y Racha— caben con un relleno
  lateral de 4 px. Una tabla que trae más —el récord en su conferencia o grupo,
  AVG o empates— esconde además JJ, ese récord y Racha. Lo decidió Alfredo el
  2026-12-06 (PD-36) con las medidas de ONEFA: su tabla de conferencia con AVG
  pedía 419–439 px y no cabía ni en un teléfono de 412. JJ se deduce de G y P, y
  AVG se queda porque decide el empate. La regla es por columnas y no por liga:
  la de la LFA, que no trae ninguna de más, conserva su JJ y su racha. En la
  computadora y en la imagen para compartir salen todas. En 320 px todavía se
  desliza un poco.
- **La ventana Competencia no se desliza en un teléfono** (PD-41, 2026-12-06). Sus
  cuatro pestañas pedían 355 px y empujaban la ventana entera de lado, con "Vista
  previa" fuera. Ahora hace lo mismo que las pestañas del calendario: en el teléfono
  se reparten el ancho sin márgenes y caben desde 360 px; en 320 se desliza la barra y
  no la ventana.
- **Si la ventana Competencia no puede cargar, lo dice y deja cerrarla.** Sus cinco
  lecturas van juntas, y si una fallaba la pestaña Fases leía el catálogo de un `null`
  y el panel entero de la liga se cambiaba por "Algo salió mal". Se encontró el
  2026-12-06 al revisar PD-41.

### Verificado contra la base real (2026-09-16)

Se probó con los datos de **LFA 2025** (temporada cerrada, sin quiniela activa)
y se leyó **ONEFA 2026** sin escribirle nada. Todo lo que escribieron las
pruebas se deshizo; la base quedó igual.

- Migraciones aplicadas y `scripts/verify-standings.mjs` en verde.
- Tabla de LFA correcta: 8 equipos, 8 juegos cada uno. Los 3 partidos de
  postemporada quedaron fuera **sin que nadie capturara una fase** — salieron
  de `week_label`, que era justo la promesa del diseño.
- Desempates verificados a mano: OSOS 2º sobre CAUDILLOS (les ganó 35-21 en la
  J7) y DINOS 5º sobre RAPTORS (44-43 en la J4). Detalle fino que salió bien:
  **la semifinal OSOS-CAUDILLOS no se usó para desempatar**, porque un partido
  que no cuenta para la tabla tampoco cuenta para el "entre sí".
- Campeón derivado del partido de la final (MEXICAS), override manual, y la
  adopción de jornadas: 3 partidos asignados de un golpe.
- ONEFA: sus dos conferencias producen dos tablas (14 Grandes con 14 equipos,
  Nacional con 18) y la columna "en conferencia" se separa del récord general.
- **El ranking de predicciones en curso no se movió**: 36 participantes, 433
  puntos, cero diferencias entre el SQL viejo y el nuevo.
- Navegador (Playwright): pestaña pública de Posiciones, modal ⚙ competencia
  con sus cuatro secciones, alta de fase con adopción, alta de título, y el
  campeón apareciendo en la página pública. En teléfono la tabla general
  **cabía sin deslizar** (se ocultan escudo, PF y PC; DIF ya resume a esas dos);
  las de conferencia no, y nadie lo midió hasta el 2026-10-12 (PD-36, cerrado el
  2026-12-06: ver "Decisiones que parecen detalles y no lo son").
- Tras corregir el reglamento de ONEFA: sus tablas ordenan por **juegos
  ganados**, y como los empatados en 2-0 no se enfrentaron, el criterio "entre
  sí" se salta solo y decide la diferencia de puntos — la regla tal cual.
- Migraciones corridas **dos veces seguidas** sin dejar candados colgados, y el
  arranque sigue en 9s (ver "El candado de migración").
- Reglamento por nivel, con la NFL configurada de verdad: tabla de división y
  de conferencia con procedimientos propios y la general heredando el base.

Lo que encontró salir del código y probar de verdad — ninguno lo podía
atrapar una prueba unitaria, porque en todos el dato de prueba lo inventaba el
mismo código que se estaba probando:

**Contra la base real:**

1. **El estado era `'finished'`, no `'final'`.** La primera versión comparaba
   contra un valor inventado, así que la tabla habría salido **toda en ceros**.
   Peor: la regla real de "ya terminó" ni siquiera es esa comparación — un
   partido en `'scheduled'` también terminó si su categoría tiene auto-status y
   ya pasó la ventana. Ahora la tabla usa `MATCH_IS_FINAL_SQL` de
   `utils/scoring.js`, la misma que los rankings de predicciones, y el motor
   recibe `is_final` ya resuelto en vez de mirar `status`.
2. **Crear una fase no servía de nada sin reasignar los partidos a mano.** Con
   133 partidos en ONEFA eso no era aceptable. Al crear una fase se pueden
   adoptar las jornadas que ya existen (`adopt_week_labels`), y eso solo toca
   los partidos que no tienen fase propia.
3. **El candado de migración estaba filtrado en una conexión ociosa.** Salió al
   colgarse un script de prueba; es lo más grave de la lista porque habría
   colgado el siguiente arranque del servidor. Tiene sección propia más abajo.

**En el navegador:**

4. **El formulario de fase seguía mandando `'regular'`** después de renombrar
   los sistemas de competencia — un valor que ya no existe. Crear una fase sin
   tocar el selector habría fallado. Lo destapó crear una de verdad, no leer el
   código.
5. **Aplicar un preconfigurado dentro de un nivel no surtía efecto.**
   `setCriterios` y `setModo` se llaman en el mismo evento y ambos partían del
   mismo objeto de estado viejo, así que el segundo pisaba al primero y el
   cambio se perdía en silencio. Pasan a la forma funcional de `setState`.

### Lo que queda abierto

- El orden con que se comparan los lugares extra (`cross_tiebreakers`) ya se
  guarda por regla, pero en el panel todavía no se puede elegir: solo lo pone
  el Modo ONEFA, y sin él se usa % de ganados → diferencia → anotados.

### La imagen para compartir

Cada tabla de la página pública del torneo tiene su botón **Generar imagen**:
la dibuja en el navegador con canvas 2D, en publicación (1080×1350) y en historia
(1080×1920), y la comparte o la descarga. No toca el backend: dibuja el mismo
`GET /leagues/branches/:id/standings` que pinta la pestaña, sin recalcular nada.

La imagen es **una cancha de pie, vista desde arriba**, con una end zone arriba y
otra abajo. Con la imagen de un partido comparte el pasto de noche, las franjas de
las end zones, los cascos y la letra, que viven en `utils/shareCardField.js`: se
reconoce como la misma pieza sin estar armada igual.

La versión anterior, del mismo 2026-11-05, ponía encima de la tabla una cancha
acostada como la de un partido, con las end zones del primer lugar y su casco en
medio. Alfredo la quitó por dos razones que siguen mandando aquí: le quitaba
protagonismo a las cifras y le quitaba neutralidad al medio.

- **Las cifras son lo que se viene a ver.** De una línea de gol a la otra no hay
  más que equipos y sus cifras: ninguna portada, ningún casco a media cancha.
- **La imagen no se personaliza con ningún equipo.** CFBAMX es un medio, y una tabla
  pintada del color del primer lugar toma partido. Las dos end zones son de un color
  fijo, el mismo en toda tabla, y el primer lugar se escribe igual que el último. El
  color de cada equipo lo pone su casco y nada más. Tampoco van del color de la liga:
  se midió, y LFA, ONEFA y PFL salen verdes; una end zone verde sobre pasto verde no
  se distingue.
- **La tabla es la cancha, no va encima de ella.** Cada equipo es una franja de pasto,
  así que el corte alternado de una cancha de verdad es a la vez la cebra de la tabla,
  y lo que separa a un equipo del siguiente es una línea de yarda, de banda a banda.
  Las marcas de cada yarda van pegadas a las dos bandas, cuatro por renglón. Es lo que
  hace que esta imagen se reconozca sin leerla.
- **No lleva números de yardas.** En una tabla cada número es un dato, y un "30"
  pintado junto al 5.º lugar solo confunde. Donde la cancha lleva sus números va el
  lugar de cada equipo.
- **A la izquierda de esta cancha hay una banda, no una end zone.** Por eso se fue la
  columna pintada del color de cada equipo que traía la versión anterior: los cascos
  van directo sobre el pasto, como en la portada de un partido, y lo que se gana a lo
  ancho es de las cifras.
- **Lo demás va en las end zones.** Arriba, la liga, el título, el detalle y, pegadas a
  la línea de gol, las etiquetas de las columnas. Abajo, la fecha de corte, la marca
  y la leyenda.
- **La cancha llena la imagen, y el alto del renglón sale de cuántos equipos hay**
  (`geometriaDeTabla()`, en `shareCardField.js`, con sus pruebas): de 54 px con los 19
  de la Nacional a 170 con 6, en
  publicación. Un renglón no pasa de 170 px en publicación ni de 230 en historia,
  porque el ancho es el mismo en los dos formatos y más alto ya no lleva letra más
  grande sino aire; lo que sobra lo reparten las dos end zones. La excepción son las
  tablas de cuatro equipos o menos: la cancha se queda siempre con tres cuartos de lo
  que hay entre las end zones, o el título volvería a comerse la imagen.
- **Cada columna mide lo que ocupa su cifra más ancha**, contra los datos de esa
  tabla, en vez de un ancho fijo calibrado para la peor. Con eso PUMAS FES ACATLÁN
  UNAM cabe en una sola línea entre las diez columnas de la Nacional, con cifras y
  nombres de 28 px en renglones de 54; la primera versión de esta imagen traía 17 y
  20 en renglones de 41.
- **Las cifras crecen con el renglón hasta 44 px, y ceden ante el nombre.** Bajan de
  letra hasta que todos los nombres caben sin recortarse y miden al menos nueve
  décimas de la cifra, para que en un renglón alto el nombre no se vea chico: 44 px
  en la LFA y la PFL, y de 31 a 33 en los grupos de ONEFA, que llevan diez columnas.
  Desde 66 px de renglón un nombre puede ir en dos líneas parejas (`splitName()`):
  "PUMAS FES / ACATLÁN UNAM". La pill de comodín cuenta al partir, y si no cabe junto
  al nombre va sola abajo. Solo el que ni con la letra más chica cabe se recorta con
  "…", y no arrastra a los demás.
- **Lleva todas las columnas de la tabla en pantalla**, en el mismo orden: JJ,
  G, P, E si hubo empates, PTS o %, el récord dentro de la conferencia o el
  grupo, PF, PC, DIF, AVG si el reglamento de la tabla usa el goal average, y
  racha. Ninguna se suelta para darle aire al nombre. La regla es
  `imageColumns()`, con sus pruebas. Las cifras van alineadas a la derecha, para
  que unidades y decenas caigan unas sobre otras; el récord y la racha, centrados.
- **Una imagen por tabla, no una por rama.** En una rama por conferencias cada
  conferencia lleva su botón: las dos de ONEFA juntas son 33 renglones, que en
  un celular no se leen. Y es como las publican las ligas.
- **Lo que la tabla marca, la imagen también**: la banda izquierda va en amarillo en
  los renglones de los que clasifican, la línea de yarda del corte es la raya amarilla
  —la que en la tele marca hasta dónde hay que llegar—, y siguen la pill de comodín,
  el asterisco del empate que el reglamento no resolvió y el renglón atenuado del que
  no ha jugado. Callarlo haría pasar por resuelto un empate que no lo está —la misma
  razón por la que la tabla lo marca—, y la imagen circula sin la página al lado. La
  leyenda explica solo las marcas que aparecen.
- **Lleva la fecha de corte** ("Al 12 de octubre de 2026"): una tabla sin fecha
  que circula por WhatsApp no dice de qué jornada es.
- **Nombra la tabla completa**: "Conferencia NACIONAL", "Grupo CENTRO". En la
  página basta "NACIONAL" porque la pestaña de arriba dice "Por conferencia";
  la imagen viaja sin esa pestaña.
- **Cada casco se pone como en la página de su partido**: directo sobre el pasto, en
  placa o en disco, según la misma lectura del logo (`pinturaDelLogo`). De esa lectura
  la imagen solo usa la forma; `brand_color` sigue viajando en cada renglón de la tabla
  y hoy nadie lo lee ahí.
- **Los escudos se piden a Cloudinary al tamaño en que se pintan**
  (`imagenAjustada`), y el que no llega en 8 s sale con iniciales: una imagen
  con un logo de menos es mejor que un botón atorado en "Generando imagen…".
- **Solo en la página pública.** La vista previa del panel de la liga no lleva
  el botón: ahí la tabla todavía se está configurando.
- **La imagen se abre en una ventana encima**, la misma de la imagen de un partido,
  y el botón se queda en su lugar. Hasta el 2026-11-09 se abría dentro de la tabla,
  junto a su nombre, y la empujaba hacia abajo —440 px en un celular de 390—; lo
  pidió Alfredo, y ese mismo día pasaron a la misma ventana las otras tres que lo
  hacían: el bracket, el ranking de predicciones (también el de una quiniela) y la
  tarjeta de un jugador. En todas la imagen se encoge con la ventana, sin pasar
  de 260 px, y los botones bajan a otro renglón si no caben: a 320 px se deslizaban
  de lado.
- Cómo se escribe cada cifra (`.750`, `3-1-1`, `+12`) salió de
  `StandingsTable.jsx` a `utils/standingsFormat.js`, para que la tabla y la
  imagen no puedan decir cosas distintas.
- **La imagen del ranking de predicciones es esta misma tabla** desde el
  2026-12-02. Cómo se acomodan las cifras, los nombres y las columnas, y el alto de
  cada renglón, salieron de `standingsShareCard.js` a `shareCardField.js` ("La tabla
  sobre la cancha"), y las dos imágenes los usan: lo que cambie ahí cambia en las dos.
  Ver "La imagen del ranking", en "Predicciones y quinielas".

Lo que encontró verla en el navegador con las tablas reales de producción, y no
veía ninguna prueba:

1. La primera versión de la cancha recortaba "PUMAS FES ACA…" en las historias y en
   los grupos: las cifras crecían con el renglón sin ver el ancho. Y la cancha de pie
   volvió a tropezar ahí, peor: en los grupos de ONEFA, con renglones de 150 px y
   cifras de 44, ningún nombre cabía ni a la mínima, un nombre que no cabe dejaba de
   contar para la regla, las cifras no cedían y salía "P…". Por eso la regla ya mira
   cuántos nombres se recortan, y no solo de qué tamaño quedan.
2. Al partir un nombre sin contar la pill de comodín quedaba "BÚHOS GUI…": la línea
   de abajo era la larga, y era la que llevaba la pill. Y "LOBOS UADEC", que solo se
   parte de una manera, seguía recortado hasta que la pill pudo ir sola abajo: eso
   salió al revisar las 9 tablas públicas, no las 4 de la primera vuelta.
3. Con todas las marcas a la vez, la pill de comodín de un equipo le quitaba ancho
   al nombre de todos. Cada renglón descuenta solo lo suyo.
4. Con 6 equipos y el primer tope del renglón, la end zone de arriba de una historia
   medía 516 px: era otra vez la portada, ahora vacía. De ahí salieron el tope de hoy
   y el mínimo de cancha para las tablas de cuatro equipos o menos.

**Fuera de esta versión:**

- **El campeón.** La página lo pone arriba de las tablas; la imagen es solo la
  tabla. Si se agrega, va aparte: el primer lugar no siempre es el campeón.
- **Todas las tablas de un nivel en una sola imagen** (los tres grupos de ONEFA
  juntos).
- El botón **Compartir** no se ejercitó en Playwright, porque abre el panel
  nativo del sistema. Es el mismo código que el del ranking, que ya está en
  producción.

### El bracket de los playoffs (2026-11-01)

Lo pidió Alfredo cuando la Conferencia Nacional de ONEFA terminó su temporada
regular: que el calendario enseñe el bracket —quién se enfrenta a quién y,
conforme se juega, quién avanza—, **sin crear partidos**. Los partidos de
playoffs se siguen capturando a mano, como siempre; el bracket los lee.

**No se guarda nada.** Se arma al leer, como la tabla y el campeón, con lo que
ya existía: la regla de clasificación (quién pasa), las tablas (en qué lugar
quedó cada quien), las fases de eliminación directa que siguen (las rondas) y
los partidos de playoffs capturados (quién ganó). No hay columna nueva ni
migración. La lógica vive en `utils/bracket.js`, pura y con sus pruebas, y
`utils/branchStandings.js` le pasa los datos, igual que al motor de la tabla.

Hace falta que la rama tenga las dos cosas declaradas: una regla de
clasificación y, después de su fase, fases de **eliminación directa**. Sin
ellas no hay bracket que armar. El 2026-11-01 solo ONEFA las tiene (Modo
ONEFA): LFA tiene una fase "Postemporada" pero ninguna regla.

**La siembra (era PD-40).** Los clasificados se numeran por lugar: primero
todos los primeros lugares de sus tablas, luego todos los segundos, y así hasta
`top_n`; al final, los lugares extra, en el orden en que clasificaron. Dentro
de cada lugar se ordenan con los criterios con que se comparan los lugares
extra (`cross_tiebreakers`; en ONEFA, % de ganados y luego goal average), por
la misma razón que ellos: son equipos de tablas distintas que quizá nunca se
enfrentaron.

- **Nacional**: los tres líderes de grupo son 1 a 3, los tres segundos 4 a 6 y
  los dos mejores terceros 7 y 8. Con los datos de producción del 2026-11-01
  sale el mismo orden que publicaron los medios: Leones UANQ, Águilas UACH,
  Pumas Acatlán, Tecos UAG, Potros Salvajes UAEM, Potros ITSON, Lobos UADEC y
  Búhos IPN.
- **14 Grandes** (los 8 primeros de una sola tabla): en cada lugar hay un solo
  equipo, así que la siembra es el orden de la tabla, con su reglamento
  completo.
- Lleva asterisco, como en la tabla, el número que no decidió ningún criterio:
  dos del mismo lugar que esos criterios no separan, o un equipo cuyo lugar en
  su propia tabla quedó en empate sin resolver.

**Los cruces.** En la primera ronda, el mejor sembrado contra el peor (1–8,
2–7, 3–6 y 4–5), y el mejor sembrado es el local: va arriba. Las siguientes
**se reacomodan**: los que siguen vivos se ordenan otra vez por su siembra y el
mejor recibe al peor. Es como juega ONEFA —lo decidió Alfredo el 2026-11-01; en
2025 la Nacional jugó semifinales 1–4 y 2–3— y es la costumbre en México. Por
eso una ronda se conoce hasta que termina completa la anterior: antes no se
sabe quién es el peor que sigue vivo. La imagen de la Nacional 2026 que
circuló en redes cruza al ganador de 1–8 con el de 3–6; no es así como se
juega.

- Con un número de clasificados que no es potencia de dos, los mejores
  sembrados descansan la primera ronda: con 6, el bracket es de 8 y al 1 y al
  2 no les toca rival.
- **Fuera de esta versión, el bracket fijo** (el ganador de 1–8 contra el de
  4–5, pase lo que pase). Ninguna liga de la app lo usa hoy; entra como una
  columna de la regla de clasificación el día que una lo pida. Mientras, una
  liga que juegue así ve la proyección reacomodada hasta que captura sus
  partidos, y entonces manda lo capturado (abajo).

**Los partidos: lo capturado manda.**

- Cada cruce encuentra su partido por **la pareja de equipos**: en eliminación
  directa dos equipos se enfrentan una sola vez, así que la pareja basta, se
  haya capturado con la fase "Cuartos de final" o solo con la jornada
  "PLAYOFF". Cuenta cualquier partido de eliminación directa de la rama entre
  esos dos.
- Avanza quien tiene más puntos con el partido terminado, con la misma regla de
  "ya terminó" que la tabla y la quiniela. Un empate capturado no hace avanzar
  a nadie.
- **Si la liga cruzó distinto, gana el partido.** Si en el cruce del 1 contra
  el 8 se capturó, con la fase de esa ronda, al 1 contra otro equipo, el cruce
  se corrige con ese partido y el bracket sigue desde ahí. Es lo que hace las
  veces de una siembra a mano, que queda fuera de esta versión. Un partido de
  playoffs que no cabe en ningún cruce no se adivina: el público no lo ve en el
  bracket y la vista previa del panel lo avisa.
- El campeón del bracket es el ganador de la final. El título "Campeón de
  conferencia" de la pestaña Posiciones sale del partido de la fase Final, así
  que al capturar la final hay que elegirle esa fase, como ya decía el Modo
  ONEFA.

**Cuándo aparece.** Cuando la conferencia termina su temporada regular: todos
sus partidos que cuentan para la tabla tienen marcador final. Nadie lo
enciende (decidido por Alfredo el 2026-11-01); ese día la Nacional ya estaba
completa y a 14 Grandes le faltaban 7 partidos. También aparece en cuanto se
captura su primer partido de playoffs, aunque quede uno de temporada regular
sin marcador: con los playoffs empezados, esconderlo por un partido olvidado
sería peor. Antes, solo lo ve la liga, en Competencia → Vista previa, con
cuántos partidos faltan: es una proyección que cambia cada jornada.

**Dónde se ve.**

- Al final de la pestaña Calendario del torneo, uno por conferencia: abajo del
  último partido, que en playoffs es justo el último cruce. Un botón **Ver
  bracket** junto al número de partidos baja hasta él, porque con 141
  partidos el final queda lejos.
- Se pide aparte (`GET /leagues/branches/:id/bracket`) y solo en las ramas con
  regla de clasificación, por lo mismo que la tabla: el calendario se pinta
  sin esperarlo, y a las ligas sin playoffs no les cuesta nada.
- En la computadora va en espejo, como la imagen de guía que pasó Alfredo: la
  mitad del 1 a la izquierda, la del 2 a la derecha y la final al centro, con
  el campeón. Cada equipo lleva su escudo, su siembra y su nombre; cada cruce,
  su fecha o su marcador, y liga a la página del partido; el que pierde queda
  atenuado. En el teléfono el espejo no cabe con nombres —siete columnas en
  360 px—, así que ahí las rondas van una debajo de otra.
- **Del lado derecho, el logo de visitante** (lo pidió Alfredo el
  2026-11-01). Un escudo casi siempre es un casco que mira a la derecha: del
  lado derecho del espejo le daría la espalda al centro. El logo de visitante
  es justo el que el equipo sube mirando al otro lado, así que ahí va ese, y
  sin él, el de siempre. Lo decide `logoForSide()` para la página y la imagen
  por igual. El campeón y la lista del teléfono no tienen lado y van con el de
  siempre. Es del lado donde se pinta, no de quién es local: con el reacomodo,
  un equipo del lado derecho puede jugar la semifinal en la columna izquierda,
  y ahí mira a la derecha como todos los de ese lado.
- **Generar imagen**, en publicación (1080×1350, el tamaño de la imagen de
  guía) e historia (1080×1920). Lleva los nombres y no solo los escudos: la
  imagen circula sin la página al lado. Ver "La imagen del bracket", abajo.

**Verificado (2026-11-01).** La siembra se probó con las tablas reales de los
grupos de la Nacional (`tests/unit/bracket.test.mjs`), y el armado completo
—`bracketsOf()`, la misma función de la ruta— con los 141 partidos y las tablas
de producción leídos de la API pública, sin tocar la base: Nacional sale
publicada (77 partidos jugados, 0 pendientes) con el orden que publicó la liga,
y 14 Grandes no (le faltaban 7). Las rutas, contra `desarrollo-local`. En el
navegador, la página real con ese bracket inyectado —ahí ONEFA no tiene fases—
en escritorio y a 390 px, con cuartos jugados, semifinales reacomodadas y
campeón; la imagen en sus dos formatos; la vista previa del panel, y LFA, que
sin regla no pide el bracket ni enseña el botón.

Lo que encontró verlo, y no veía ninguna prueba:

1. Con una semifinal jugada y la otra no, la final salía en blanco: la regla de
   "una ronda reacomodada espera a la anterior" también detenía la final, que
   no tiene nada que reacomodar. El que ya ganó su semifinal aparece desde ese
   momento, de su lado.
2. Bajo el campeón decía "FINAL · FINAL" con la final terminada, y "VS" en la
   imagen con la final por definir. La frase del centro es ahora una sola
   función (`finalLabel`) que usan la página y la imagen.
3. Un cruce sin partido capturado decía "Partido por capturar", que es el
   idioma de la liga y no el de la afición: dice "Fecha por confirmar".

**Fuera de esta versión:**

- **La siembra a mano.** Si la liga siembra distinto de lo que dice la tabla
  (un sorteo, una sanción), hoy lo corrigen sus propios partidos al
  capturarse con su fase (arriba). Un `*_override` de la siembra, como el del
  campeón, entra si eso no alcanza.
- **El bracket fijo**, ver arriba.
- **Una imagen con las dos conferencias juntas.** Como la tabla: una por
  conferencia.

### La imagen del bracket

Lo pidió Alfredo el 2026-11-05: que se viera más formal y profesional. La versión de
antes era la pieza previa a la cancha de noche —verde claro con rayas, cajas redondeadas,
una pill amarilla y siete `?`— y al verla con el bracket real resultó que además perdía
datos: cortaba la hora de un partido en la publicación ("7 NOV · 12:00 P…") y la de los
cuatro en la historia. Ahora es un **bracket clásico sobre la misma cancha de pie de la
imagen de la tabla**: el marco de cal, las dos end zones de color fijo y la letra viven en
`utils/shareCardField.js`, y lo que va entre las dos end zones lo pone cada imagen.

- **Cada partido es una caja de dos renglones, y el resultado se lee ahí.** Siembra,
  casco, nombre y marcador, con los dos marcadores uno encima del otro. Es la decisión
  que manda en esta imagen, y salió de corregir la primera versión de ese mismo día, que
  ponía un equipo hacia cada lado de dos líneas, con la siembra, el récord y el marcador
  alrededor de un casco grande. Alfredo aprobó el fondo y regresó lo demás: *"no se
  distinguen las cosas porque quedan muchos numeros amontonados, por ejemplo no es claro
  el asunto de los marcadores"*. Tenía razón: los dos marcadores de un partido quedaban a
  más de 200 px de distancia. Un bracket es para saber quién jugó contra quién y cómo
  quedó, y esa forma no se reinventa.
- **Las dos cifras de un renglón no se pueden confundir.** La siembra es chica y gris, en
  la orilla, y el marcador es lo más grande de la caja, en su propia celda, del lado por
  donde sigue el bracket. El récord se fue por lo mismo: era la tercera cifra junto al
  casco. Sigue en la página.
- **La celda del marcador va siempre**, aunque esté vacía: es el lugar donde cae el
  resultado, y así la imagen del jueves y la del domingo tienen el mismo acomodo.
- **El ganador se marca en un solo lugar:** su marcador y una barra junto a él, en
  amarillo; el que pierde queda atenuado, como en la página. Es lo único amarillo de una
  caja y es lo mismo para todos: la imagen no se personaliza con ningún equipo (ver la
  tabla, arriba).
- **Sigue en espejo, ahora en tres columnas.** Cinco columnas de cajas con renglones no
  dejan un nombre legible en 1080 px. Pero los cruces de una mitad no comparten altura,
  así que van en una sola columna de 318 px, y cada ronda queda en el recodo del corchete
  que une a la anterior (`centroDe`): es el árbol de siempre, plegado para una imagen
  vertical. La semifinal sale derecho a la final, sobre la yarda 50. La mitad derecha es
  el espejo de la izquierda, con el logo de visitante, y la final no tiene lado: lleva el
  de siempre.
- **Las líneas van sólidas, y la leyenda dice lo que ellas no pueden.** Este bracket se
  reacomoda: con sorpresas, un equipo cambia de lado y el ganador del 1–8 no juega contra
  el del 4–5, así que el corchete no es un camino fijo. La primera versión las punteaba
  para no afirmar un cruce que nadie ha decidido; Alfredo pidió un bracket clásico y van
  como en cualquiera. Lo que sigue diciendo que no es un camino fijo es "Se reacomodan
  cada ronda", en el pie.
- **Un cruce que todavía no se arma es una caja punteada con el nombre de su ronda**, sin
  `?`. Punteado quiere decir "todavía no se sabe", y al armarse se vuelve una caja como
  las demás.
- **La tira de arriba lleva la ronda y la fecha**, en una sola letra para toda la imagen,
  la que hace caber a la más larga: ninguna hora se corta. Un cruce jugado dice su día
  ("6 NOV") y no "FINAL", que repetido siete veces se confunde con la ronda. El en vivo va
  en rojo, y un cruce sin partido capturado dice "POR CONFIRMAR".
- **La letra del nombre sale del nombre más largo**, porque todas las cajas llevan la
  misma: 24 px en la Nacional, donde manda SALVAJES UAEM, y 31 en 14 Grandes, contra 17 de
  antes. Si cabe en una línea va en una; si no, en dos parejas ("PUMAS FES / ACATLÁN
  UNAM"). El casco mide 59 px: es más chico que los 131 de la primera versión, a cambio de
  que el nombre y el marcador se lean. La celda de la siembra y la del marcador miden lo
  que ocupa su cifra más ancha, igual que las columnas de la tabla.
- **La copa va encima de la final**, en contorno, pintada con cal como todo lo demás. Al
  terminar la final abajo sale el nombre del campeón, y se encoge si hace falta para no
  pisar la línea de gol.
- **La leyenda explica solo lo que aparece:** en un bracket de 4 o de 2 no hay nada que
  reacomodar y esa línea no sale. El aviso del asterisco va debajo de la fecha de corte.

Lo que encontró verla en todas sus etapas, y no veía ninguna prueba: los marcadores de
dos dígitos tocaban la barra del ganador, la yarda 50 pasaba por detrás del texto de las
cajas vacías, y medir la letra enseñó que el primer acomodo dejaba los nombres de la
Nacional en 21 px: las celdas tenían holgura que le devolvió 3 px al nombre sin tocar el
marcador. De la primera versión quedó otra lección: con el campeón, la copa se salía de la
cancha. Nada de eso se ve en el bracket de hoy, que todavía no tiene un partido jugado.

**Verificada (2026-11-05)** con el bracket público de la Nacional, leído en solo lectura,
y con el `buildBracket()` real del backend para armar lo que todavía no pasa: cuartos a
medias con uno en vivo, semifinales reacomodadas, una semifinal jugada, la final y el
campeón; 14 Grandes con sus nombres y logos reales; 2, 4, 6 con descansos, 12 y 16
equipos; sin logos, con siembras empatadas y con nombres larguísimos. Un detector sobre
`fillText` comprobó en las 28 imágenes que nada se recorta, se encima ni se sale de la
cancha. Por la página real, en escritorio y en tamaño de celular: generar, cambiar de
formato, descargar y cerrar, sin errores en consola. Como la cancha pasó de
`standingsShareCard.js` a `shareCardField.js`, la imagen de la tabla se comparó contra la
de antes en las 5 tablas de ONEFA y los dos formatos: 10 imágenes iguales píxel por píxel,
con el control viejo contra viejo en cero y un control negativo que sí encuentra
diferencias. Desplegada ese día, y en el sitio público salió en sus dos formatos, en
escritorio y en tamaño de celular, sin errores. Sin probar en un teléfono real ni en
Safari, y el botón **Compartir** abre el panel nativo del sistema, así que no se ejercitó.

**Fuera de esta versión:** el récord y de dónde viene cada sembrado ("1.º de BAJÍO",
"Comodín"), que la página sí enseña. Entrarían como texto chico debajo del nombre, y
habría que verlo: son justo las cifras que estorbaban.

## Predicciones y quinielas

La función con más uso medible de la app, y la única que trae gente que no
administra nada: el aficionado entra al calendario, vota quién gana y vuelve a
ver dónde quedó. Al verificarla contra la base (2026-09-16) el concurso en curso
tenía **36 participantes y 433 puntos**.

### El voto es definitivo

`predictions` guarda una fila por usuario y partido, y **no hay ruta para
editarla ni borrarla** — a propósito, como una quiniela de papel. Un segundo
voto en el mismo partido responde `409`, no sobrescribe.

Votar después de que el partido arrancó se rechaza comparando `match_date`
contra la hora del servidor, **no contra el `status`** — que alguien puede
olvidar mover, y entonces se estaría votando un partido que ya va en el tercer
cuarto.

### Los puntos viven en un solo lugar

Todo el criterio está en `utils/scoring.js` y lo comparten **los tres rankings**
(el del calendario, el de una quiniela y "mis estadísticas"). Con tres copias,
tarde o temprano una reparte puntos que otra no:

- 1 punto por acierto; **2 si el partido es de fase final**.
- Los amistosos/scrimmage no cuentan para nada.
- Un partido **no reparte puntos hasta que terminó** (`MATCH_IS_FINAL_SQL`). El
  marcador parcial que va subiendo el organizador mientras el juego sigue en
  vivo todavía no califica a nadie.
- El % de aciertos se calcula solo sobre lo ya calificado y **no interviene en
  el orden** — el orden es por puntos.

Desde el modelo de competencia (sección anterior), los 2 puntos de fase final
salen de la **fase resuelta** y no de la etiqueta de jornada escrita a mano. Eso
arregló un caso real: una liga que le llama "Liguilla" a su fase final antes no
repartía los 2 puntos, porque esa etiqueta no estaba en una lista hardcodeada.

Lo mismo quedó para **qué es un amistoso** el 2026-09-27: el ranking del
calendario y "mis estadísticas" todavía preguntaban por la etiqueta
(`week_label = 'SCRIMMAGE'`) y el de la quiniela por la fase
(`MATCH_IS_EXHIBITION_SQL`). Medido en producción antes de cambiarlo: de 1,778
predicciones, las dos preguntas coincidían en todas (6 en amistoso), así que
unificarlo no movió a nadie del concurso. Ahora los tres preguntan a la fase.

**El orden también vive en un solo lugar** desde ese día
(`utils/rankingPredicciones.js`): puntos → aciertos → calificadas → total, y un
empate exacto **comparte lugar** (`position` en la respuesta). Lo usan los dos
rankings y los avisos de "Mis notificaciones" —ver "Los avisos de tus
predicciones"—, que avisan si acertaste y en qué lugar vas al cerrar cada
jornada.

### La fila dice aciertos

Una fila del ranking trae dos cuentas distintas: `99/129 aciertos` son partidos
acertados sobre partidos calificados, y `101 pts` son puntos. Durante la temporada
regular siempre coinciden, así que nadie tenía por qué distinguirlas. El
2026-11-07, con los dos primeros playoffs de ONEFA calificados, el primer lugar
quedó con 101 pts y 99/129, y Alfredo lo leyó como un error. No lo era: son 97
aciertos de temporada regular más 2 de playoff, que valen 2 cada uno. Se comprobó
partido por partido contra el ranking público y cuadró en las 38 filas.

La fracción **no se cambió a `101/129`**, aunque fue lo primero que se pidió:

- Diría 101 aciertos donde hay 99.
- Quien acertara todo saldría con 131 de 129, más de 100 %, y la diferencia crecería
  en cada ronda de playoffs.
- Taparía un dato del concurso: el segundo lugar lleva más aciertos (100) que el
  primero, que va arriba por los puntos dobles.

Lo que se hizo fue decirlo en la misma fila: `99/129 aciertos · 2 en fase final ·
77%`. Quien no tiene aciertos en fase final conserva la fila de siempre. La frase
sale de `utils/rankingFormat.js`, la misma en la pestaña Ranking y en la quiniela;
la imagen para compartir dice lo mismo en columnas, desde el mismo archivo (ver "La
imagen del ranking", abajo).

El número lo cuenta el **backend** (`correctFinalPhase`, en los dos rankings) con
la misma pregunta que reparte los 2 puntos, `MATCH_IS_ELIMINATION_SQL`. Restar
puntos menos aciertos en la pantalla da lo mismo hoy, pero sería otra copia de la
regla de puntos: el día que una final valga 3, la fila diría "2 en fase final" por
un solo acierto.

En celular el detalle baja a su propio renglón, debajo del nombre. Al lado del
nombre le quedaba una columna de 50 px, y a 360 de ancho la frase larga salía en
seis líneas.

### La imagen del ranking (2026-12-02)

La pestaña Ranking y la quiniela tienen su botón **Generar imagen**: el Top 10 de lo
que se está viendo, en publicación (1080×1350) y en historia (1080×1920), dibujado en
el navegador con canvas 2D (`utils/rankingShareCard.js`). No toca el backend: dibuja
la misma respuesta que pinta la pestaña, sin recalcular nada.

Hasta el 2026-12-02 era la pieza anterior: el fondo verde claro con rayas, el torneo
como título y una caja redondeada con la lista. Alfredo pidió que se viera con
coherencia a como quedó la imagen de la tabla de posiciones, y ahora **es la misma
cancha de pie** (ver "La imagen para compartir", en "Tabla de posiciones"): las dos
end zones de color fijo, cada persona una franja de pasto, una línea de yarda entre
una y otra, el lugar pintado sobre el pasto, las etiquetas de las columnas pegadas a
la línea de gol, la columna que ordena con su franja amarilla, y abajo la fecha de
corte, la marca y la leyenda.

- **Es la misma tabla, no una parecida.** Cómo se acomodan las cifras y los nombres,
  en cuántas líneas va un nombre, dónde cae cada columna y el alto de cada renglón
  salieron de `standingsShareCard.js` a `shareCardField.js` ("La tabla sobre la
  cancha": `geometriaDeTabla()`, `acomodarTabla()` y las piezas que pintan), y las dos
  imágenes los usan. La de la tabla salió igual píxel por píxel después de mudarlos.
- **La frase de la fila va en columnas.** En pantalla una fila dice `110/145 aciertos ·
  10 en fase final · 76%`; la imagen lo dice como la tabla: ACIERTOS (`110/145`), FASE
  FINAL (`10`), % (`76`) y PTS (`120`), resaltado porque es lo que ordena. Las cifras
  quedan unas sobre otras y la cuenta se ve sola: 110 aciertos más los 10 de fase final
  son 120 puntos. Las columnas y las celdas salen de `utils/rankingFormat.js`, el
  archivo de la frase, con sus pruebas; la fracción sigue siendo aciertos sobre
  calificadas, nunca puntos ("La fila dice aciertos").
- **"Fase final" solo si alguien de la imagen acertó ahí**, como la E de la tabla de
  posiciones: en la temporada regular sería una columna de ceros.
- **"Predicciones" solo si alguien de la imagen no tiene nada calificado.** Su fila en
  pantalla dice "12 predicciones · sin calificar", y es lo único que lo distingue de los
  demás que van en cero: es lo que decide su lugar. Sin esa columna, al arrancar una
  temporada la imagen enseñaba tres primeros y tres cuartos lugares con las mismas
  cifras, sin decir por qué. Sus aciertos y su porcentaje van con "—": no acertó cero,
  todavía no se sabe.
- **El primer lugar se escribe igual que el décimo.** La pieza anterior pintaba de
  amarillo el podio; CFBAMX es un medio, y la tabla de posiciones tampoco trata distinto
  al líder. El lugar viene del backend, y un empate exacto comparte número.
- **Los nombres van en mayúsculas**, como los equipos de la tabla. Cada quien escribe el
  suyo como quiere, y en una misma imagen "Alfredo Reyes" junto a "CARMEN ARIAS" se ve
  como un error. El que no cabe va en dos líneas parejas.
- **Arriba lleva lo mismo que la tabla**: la liga con su logo, el torneo y el año,
  "RANKING DE PREDICCIONES" y "categoría rama", con "Quiniela «nombre»" adelante si es
  una quiniela. Las páginas le pasan el mismo encabezado que a la tabla; el calendario
  por categoría del modelo viejo no sabe el año, y lo deja fuera.
- **Abajo**, la fecha de corte ("Al 4 de diciembre de 2026"), de cuántos es el ranking
  ("Top 10 de 38 participantes") y cómo se reparten los puntos, que es lo que explica
  que una fila lleve más puntos que aciertos.

Lo que encontró verla con los dos rankings públicos (ONEFA 2026, 38 personas; PFL 2026,
una) y con once casos que los datos no traen:

1. Con pocos renglones la separación entre columnas crece, y la franja de PTS —que en el
   ranking es la última columna— pasaba la banda y se salía de la cancha. Ahora toma la
   mitad de la separación de cada lado sin pasar de la banda. En la tabla de posiciones
   la columna resaltada nunca es la última, y no cambió nada.
2. El arreglo de en medio la estiraba hasta la banda siempre, y con columnas apretadas
   se comía el borde de las cifras de "%": la regla de arriba es la de la tabla, con tope.
3. El arranque de temporada, sin nada calificado: de ahí salió la columna "Predicciones".

**Fuera de esta versión:**

- **Un empate en el 10.º lugar.** La imagen lleva los primeros diez renglones, no los
  primeros diez lugares: si el 10.º y el 11.º empatan exacto, sale uno solo. Hoy no pasa
  en ONEFA (94 y 90 puntos). Llevar a todos los empatados pide un tope, porque al
  arrancar una temporada pueden empatar todos.
- El botón **Compartir** no se ejercitó en Playwright, porque abre el panel nativo del
  sistema; es el mismo código de antes. Sin probar en un teléfono real ni en Safari.

### Dos alcances: el calendario y tu grupo

| | Ranking del calendario | Quiniela (`pools`) |
|---|---|---|
| Quién aparece | Cualquiera que haya votado ≥1 partido que cuente | Solo los miembros |
| Quién lo ve | Público, sin sesión | Solo los miembros (403 si no) |
| Cómo se entra | Votando | Con el código de la quiniela |
| Mínimo para salir | 1 predicción | Ninguno — se ve a todos desde el arranque |

El código de una quiniela (`join_code`, 12 hex) **sirve las veces que haga
falta**, a diferencia de las invitaciones de equipo, que son de un solo uso: una
quiniela se comparte en un grupo de WhatsApp y se une quien quiera, cuando
quiera. Reusarlo siendo ya miembro no reinicia tu `joined_at`.

Cuentan **todas** tus predicciones en esos partidos, aunque las hayas hecho
antes de unirte. No hay forma de emparejar el punto de partida más que crear la
quiniela antes de que arranque la temporada — limitación conocida, no descuido.

### Endpoints

| Método | Ruta | Para qué |
|---|---|---|
| POST | `/api/predictions` | Votar. Una vez por partido, definitivo |
| GET | `/api/predictions/summary?matchIds=` | Conteo por partido; con sesión, además tu voto |
| GET | `/api/predictions/my-stats` | Total, calificadas, aciertos y % |
| GET | `/api/predictions/ranking?matchIds=` | Ranking del calendario. **Público** |
| POST | `/api/pools` | Crear quiniela (quien la crea queda de primer miembro) |
| GET | `/api/pools/mine` | Mis quinielas, con cuántos miembros tiene cada una |
| GET | `/api/pools/:code` | Vista previa **pública**, antes de pedir sesión |
| POST | `/api/pools/:code/join` | Unirse |
| GET | `/api/pools/:code/ranking?matchIds=` | Ranking interno. Solo miembros |
| GET | `/api/board` | "Mi cartelera" — ver abajo |

El ranking siempre recibe **el calendario completo** que se está viendo, nunca
un recorte filtrado: si no, cada filtro de pantalla produciría una tabla
distinta y ninguna sería "el ranking".

### Frontend

- `PredictionWidget.jsx` — en `MatchCard` (cada tarjeta del calendario), mientras
  se puede votar (`votacionAbierta`, el mismo candado del backend; ver "La página
  de un partido"). Si ya votaste enseña el porcentaje en vez de los botones.
- `MatchPoll.jsx` — los mismos votos (`usePrediction`) en la página del partido,
  con espacio para enseñarlos. Ver "La página de un partido".
- `CalendarRanking.jsx` y `PoolRanking.jsx` — dentro de `CalendarViewer`. El
  detalle de su fila sale de `utils/rankingFormat.js`, igual que las columnas de la
  imagen.
- `RankingImageButton.jsx` y `utils/rankingShareCard.js` — la imagen del ranking,
  sobre la cancha de `utils/shareCardField.js` (ver "La imagen del ranking").
- Tus aciertos y "Mi cartelera" — en `/panel` (`pages/Dashboard.jsx` y
  `components/dashboard/`, ver "Mi panel").
- `PoolJoinPage.jsx` — `/quiniela/:code`, público, para abrir el link recibido.

**"Mi cartelera"** (`routes/board.js`) junta en una sola lista los partidos que
te interesan por cualquiera de tres razones: sigues ese partido, sigues a un
equipo completo (se expande a todos sus partidos de esa
liga), o predijiste. Un partido que cae en varias razones aparece **una sola
vez**, con banderas que dicen por qué está ahí. No tiene tabla propia —se deriva
de `push_subscriptions` + `predictions`— y es historial: el partido se queda en
la lista después de jugarse.

### Fuera de esta versión

Editar o borrar un voto; dinero de por medio (cobrar por participar, o apostar:
cambiaría el marco legal de la función); desempates finos del ranking (rachas,
sorpresas). Sobre este último, el comentario de `predictions.js` es explícito:
eso lo resuelve quien organice un concurso leyendo la tabla — aquí solo se rompe
el empate con los datos que ya hay, para dar un orden estable.

Los premios estuvieron en esta lista hasta el 2026-11-11, por la misma razón
legal. Ahora los pone una tienda, y salen apagados hasta que esa revisión se
haga: ver "Premios por acertar", abajo.

## Premios por acertar

Definido el 2026-11-11, a pedido de Alfredo. Una tienda le pone un premio a un
partido —un descuento en un producto de su vitrina— y quien acierta ese partido
lo recibe junto con su aviso del resultado. Es lo primero de la plataforma que le
da algo de valor a quien predice, y lo primero que una tienda hace en la página
de un partido.

El carrito, la pasarela y el botón Comprar eran la fase siguiente, y se definieron
el 2026-11-14 (ver "Compras en la vitrina"). Esta liga el acierto con el premio, y
deja que la tienda lo cobre en su mostrador con un código; que el descuento se
aplique solo al comprar es la Fase 2 de las compras.

Hasta este día, "premios o dinero de por medio" estaba en el "Fuera de esta
versión" de las predicciones porque "cambiaría el marco legal de la función".
Sigue siendo cierto, y por eso **se construye completo pero sale apagado**: ver
"Antes de prenderlo".

### Quién pone un premio

Una tienda **publicada y verificada** (`puedePremiar`, `utils/orgVisibility.js`):
la misma regla que se le pide a un medio para transmitir. La verificación
certifica quién es —el candado contra quien se registra con el nombre de una
tienda que no es—, y la publicación, porque su nombre y su logo salen en la
página del partido. Dentro de la tienda, el dueño y el administrador, con el
permiso `premios` (`utils/orgRoles.js`): los mismos que ya llevan su inventario.

Se resuelve al leer (regla 4): si CFBAMX oculta a la tienda o le quita la
verificación, **sus premios dejan de verse en todos lados, también para quien ya
los ganó**, sin borrar una fila, y vuelven en cuanto recupera las dos. Es la
palanca del admin contra una tienda falsa, como con las transmisiones.

### En qué partido

En uno **público** (su liga publicada, y no es borrador), **que no sea amistoso**
—un amistoso no reparte puntos ni avisa su resultado— y **que todavía se pueda
votar**. "Se puede votar" es exactamente el candado del voto,
`MATCH_VOTING_CLOSED_SQL` (`utils/scoring.js`): ya pasó la hora del partido, o lo
marcaron En vivo o Finalizado. Uno con fecha por definir acepta premio hasta que
lo marcan. Es una sola regla para las dos cosas a propósito: con dos copias, una
tienda podría retirar su premio cuando ya nadie puede votar.

**Uno por tienda por partido**; varias tiendas sí, y quien acierta recibe todos.
Un índice único parcial (`match_id, organization_id`, mientras no esté retirado)
lo cuida sin una pregunta previa.

### Qué promete

Un producto de la tienda que esté **a la venta y en su vitrina** (`is_active` y
`show_on_platform`) al ponerlo, con:

- **Un descuento en porcentaje entero, de 5 a 100.** El 100 se dice "gratis". No
  hay monto fijo porque el precio puede faltar (`products.price` acepta NULL).
- **Una vigencia en días desde que terminó el partido** —la pantalla ofrece 7, 15,
  30 y 60—, no una fecha. Un partido pospuesto o con fecha por definir no la
  rompe: vence a los N días de su `gradable_at`, el mismo "terminó" que reparte
  los puntos.

El premio **guarda una copia del producto** (nombre, precio, moneda y foto), no
solo su id. Un producto se borra de verdad (`DELETE /products/:id`) y su precio se
edita cuando sea, y el ganador tiene que seguir viendo lo que se le prometió. Por
eso `product_id` es `ON DELETE SET NULL`: borrar el producto no se lleva el
premio. Es la excepción a "se resuelve al leer", y por el mismo motivo que los
libros de dinero: una promesa se guarda como se hizo.

**Se puede retirar mientras se pueda votar, y no se edita.** Después queda fijo:
es una promesa a quien votó contando con él. Retirar no borra la fila
(`withdrawn_at`); para cambiar el descuento o el producto se retira y se pone
otro, y el índice parcial lo deja.

### Quién lo gana

**Todos los que acertaron**, con la misma pregunta que reparte los puntos,
`PREDICTION_CORRECT_SQL`. No hay una fila por ganador: se calcula al leer, igual
que el aviso del resultado. Si la liga corrige un marcador, el premio pasa a
quien de verdad acertó, como los puntos. Lo único que se guarda es **el canje**,
porque es un hecho: lo que la tienda ya entregó no se deshace con una corrección.

Un partido que nunca califica no entrega su premio: uno cancelado se queda
programado y sin marcador, porque no existe el estado "cancelado". Si se borra el
partido, se van sus votos y sus premios (`ON DELETE CASCADE`, como
`match_broadcasts`).

**Sin tope ni candado contra varias cuentas**, decidido el 2026-11-11: con tres
cuentas (local, empate y visita) alguien gana siempre, pero es un descuento y el
producto hay que comprarlo igual. Se mide con el uso. El candado obvio, pedir el
correo verificado, hoy sería disparejo: Render no manda correos (PD-38), así que
las cuentas nuevas de correo y contraseña nunca se verifican, y las de Google y
las anteriores a la verificación sí.

### Dónde se ve

- **En la página del partido**, debajo de "¿Quién gana?": "🎁 Premio para quien
  acierte", con el producto, el descuento y la tienda, que lleva a su vitrina. Ya
  cerrada la votación —con el mismo candado del backend, no con el estado del
  partido— avisa que cerró, y cuando el partido terminó dice "para quien acertó"
  (los tres textos salen de `textosDelPremioEnElPartido`, `utils/premios.js`; ver
  "La página de un partido"). **Solo aparece si hay premio**: no
  hay un lugar vacío esperando patrocinador, que es lo que haría que se leyera
  como anuncio (la misma razón por la que "oportunidades para el club" no se
  construye sin oferta real, ver "Cuotas del club"). No va en las tarjetas del
  calendario, ni en la imagen para compartir: no es un dato del partido.
- **En tu aviso del resultado**, debajo del marcador: "🎁 Ganaste 20% en Jersey
  oficial", la tienda, tu código y cuándo vence. **No es un aviso nuevo**: es el
  mismo `prediction_result`, con `data.prizes`. Quien no acertó recibe su aviso de
  siempre.
- **En "Mis premios" (`/premios`)**: todos los que ganaste, primero los vigentes
  con el código grande, después los usados y los vencidos. Existe porque el aviso
  sale de la bandeja a los 30 días, o por el tope de 100, y un premio puede valer
  60.

### El código y el canje

Cada ganador tiene su código, como `CFB-27-K7M2Q9`. El 27 es el premio; los seis
caracteres son el HMAC del id de la persona con un secreto propio de ese premio
(`code_secret`, que nunca sale del backend), en base32 sin las letras que se
confunden (I, L, O, U). No se guarda una fila por código: se recalcula, como el
premio mismo.

La tienda lo escribe en la sección **Premios** de su panel. El backend lee el
premio —tiene que ser de esa tienda—, calcula sus ganadores y busca cuál
coincide; tolera minúsculas, espacios, guiones y la O por el cero. Responde si
**vale**, si **ya se usó** (y cuándo) o si **venció**, y "Marcar como usado"
guarda el canje en `prediction_prize_redemptions`, con un
`UNIQUE (prize_id, user_id)` que no deja usarlo dos veces.

**La tienda nunca ve quién ganó**: ni el nombre, ni el correo, ni qué votó cada
quien. Ve cuántos ganaron y cuántos canjearon. El código es la credencial, como el
link del estado de cuenta del papá (regla 9): quien lo tiene, lo cobra, y si
alguien se lo pasa a un amigo, es un regalo. Por lo mismo, **el Aviso de
Privacidad no cambia**: la plataforma no le entrega a la tienda ningún dato de
nadie.

### El interruptor: un botón del Panel Admin

Los premios se prenden y se apagan para toda la plataforma desde **Panel Admin →
Premios**. Hasta el 2026-11-12 iba a ser una variable de Render
(`PREDICTION_PRIZES`), como `PUSH_NOTIFICATIONS`; Alfredo lo pidió como un botón en
su panel, y es mejor así: prender algo que decide él no debería pedir entrar a
Render, y una variable no dice quién la cambió ni cuándo.

- **El estado vive en la base, en `platform_switches`.** Cada vez que alguien mueve
  el botón se agrega una fila —quién y cuándo— y el estado es la última: nada se
  edita y queda el historial, que la sección enseña. **Sin ninguna fila, apagado**:
  falla cerrado, así que producción arranca apagada al desplegar. Mover el botón al
  estado que ya tiene no deja fila.
- **Un solo lugar lo lee y lo escribe**, `utils/interruptores.js`. Las rutas de los
  premios le preguntan (`premiosEncendidos()`), y el frontend no tiene el suyo:
  pregunta a `GET /prizes/status`. No se puede prender el botón y olvidar el
  backend.
- **Se ve al instante.** El backend se acuerda del estado diez segundos, para no
  preguntarle a la base en cada página de partido y en cada bandeja; apretar el botón
  actualiza esa memoria en el mismo proceso, y Render corre uno solo. Con varias
  instancias, las demás tardarían esos diez segundos.
- **Solo el admin de la plataforma lo mueve**: `GET /admin/switches` (el estado, los
  últimos 10 cambios y dos conteos) y `PUT /admin/switches/:key` (`{ enabled: true |
  false }`), las dos con `adminRequired`. La clave viaja en tres lados —el `CHECK` de
  la tabla, `INTERRUPTORES` y la sección— y `tests/unit/premios.test.mjs` falla si
  uno cambia solo (regla 6).

Apagado:

- la sección Premios no sale en el panel de la tienda, y sus rutas contestan 404;
- la página del partido, la bandeja y "Mis premios" no traen premios.

**No se borra nada**: al prenderlo, todo vuelve como estaba. Lo único que no se
detiene es la vigencia, que cuenta desde que terminó el partido: un premio que pasa
una semana apagado pierde esa semana, y mientras tanto la tienda no lo puede cobrar.
Por eso la ventana de "Apagar premios" lo dice antes de confirmar.

Junto al botón, la sección enseña lo que ayuda a decidir: si están prendidos y desde
cuándo, cuántos premios hay puestos y cuántas tiendas pueden ponerlos, qué cambia en
cada posición, quién lo movió y, mientras están apagados y en amarillo, lo que falta
para prenderlos ("Antes de prenderlo", abajo). La barra lateral lleva un punto verde
junto a "Premios" solo mientras están prendidos.

La tabla sirve para cualquier interruptor de la plataforma, y hoy tiene uno. El del
push se quedó en Render (`PUSH_NOTIFICATIONS`) a propósito: está en pausa, y lo que
falta para encenderlo está en PD-02.

Las tablas se crean igual al desplegar (regla 8), vacías.

### Antes de prenderlo

1. **Revisión legal.** Que alguien que sepa revise si un premio por acertar un
   pronóstico deportivo pide permiso de Gobernación (Ley Federal de Juegos y
   Sorteos); qué piden las reglas de PROFECO para una promoción —condiciones y
   vigencia a la vista: por eso la vigencia es obligatoria y sale junto al
   premio—, y qué pasa con los menores de edad, porque una cuenta no pide edad.
2. **Una sección en los Términos** (`pages/TermsOfService.jsx`), con su fecha
   nueva. El borrador, para que lo revise quien haga lo del punto 1:

   > **Premios por acertar una predicción.** Algunas tiendas publicadas y
   > verificadas en CFBAMX ofrecen un premio a quien acierte el resultado de un
   > partido. El premio lo ofrece y lo cumple la tienda: CFBAMX lo publica, no
   > vende el producto, no recibe pagos por él y no garantiza su existencia,
   > precio ni calidad. Participar en las predicciones no cuesta. Cada premio dice
   > su producto, su descuento y su vigencia; vence a los días indicados desde
   > que terminó el partido y se usa una sola vez, con el código que aparece en tu
   > cuenta. Si el marcador de un partido se corrige, el premio corresponde a
   > quien acertó el resultado correcto.
3. Prenderlos en **Panel Admin → Premios**. La ventana de confirmar recuerda los dos
   puntos de arriba.

### Endpoints — `routes/prizes.js` (`/api/prizes`)

| Método | Ruta | Quién | Para qué |
|---|---|---|---|
| GET | `/status` | Público | `{ enabled }` |
| GET | `/match/:matchId` | Público | Los premios de un partido |
| GET | `/mine` | Con sesión | Lo que ganaste, con su código y su estado |
| GET | `/organization/:organizationId` | Permiso `premios` | Sus premios, con votos, ganadores y canjes |
| GET | `/organization/:organizationId/matches` | Permiso `premios` | Los partidos donde puede poner uno |
| POST | `/organization/:organizationId` | Permiso `premios` | Poner un premio |
| POST | `/organization/:organizationId/:prizeId/withdraw` | Permiso `premios` | Retirarlo, mientras se pueda votar |
| POST | `/organization/:organizationId/redeem/check` | Permiso `premios` | Revisar un código, sin escribir |
| POST | `/organization/:organizationId/redeem` | Permiso `premios` | Marcarlo como usado |

Las de la tienda pasan por `storePrizesRequired` (`middleware/ownership.js`), que
es `guardaDeOrganizacion('premios')`: la primera guarda por permiso para una
organización que no es liga ni equipo, sin el respaldo por `owner_user_id`, que
una tienda nunca tuvo. Con el interruptor apagado contestan 404 antes de pedir
sesión. La bandeja (`GET /notifications/mine`) cuelga los
premios del aviso con la misma lectura que `/mine` (`premiosGanados()`); el balón
(`/mine/unread`) no los calcula, porque no cambian cuántos avisos hay.

### Frontend

- `MatchPrizes.jsx` — en la página del partido, debajo de `MatchPoll`. Pide sus
  datos solo, como "También transmiten".
- `NotificationCard.jsx` — el bloque del premio, en la bandeja y en el catálogo
  del Panel Admin. Ahí la variante con premio sale como una segunda tarjeta, "Así
  le llega si además ganó el premio de una tienda", y no en la lista de textos:
  dice lo mismo que la muestra, y como renglón se leía repetido.
- `MyPrizes.jsx` — `/premios`, con una celda en el marcador de Mi panel que solo
  sale si ganaste alguno.
- `StorePrizesSection.jsx` y la ventana "Poner un premio" (`StoreModals.jsx`) —
  la sección Premios del panel de una tienda: cobrar un código, el marcador, la
  tabla por estado y la ventana, que elige el partido con las mismas piezas que el
  panel de un medio (`MediaMatch`) y enseña el premio tal como sale en la página
  del partido (`PrizeCard`, la misma de `MatchPrizes.jsx`).
- Los textos (descuento, vencimiento, estados) salen de `utils/premios.js`.
- `AdminPrizesSection.jsx` — Panel Admin → Premios: el botón, el estado, los
  conteos, qué cambia y quién los movió. Lo que calcula (`prizesSwitch`,
  `switchChangedBy`) está en `utils/adminPanel.js`, con sus pruebas.

Se prueba con `tests/unit/premios.test.mjs` en los dos lados y con la suite
`premios.e2e.mjs`, que prende los premios con su propia cuenta de admin, comprueba
que apagados no existen en ningún lado y que prendidos vuelven sin haber borrado
nada, y los deja como los encontró.

### Fuera de esta versión

- Que el descuento se aplique solo al comprar en la vitrina: es la Fase 2 de "Compras en
  la vitrina", que ya trae el carrito, la pasarela y el botón Comprar.
- El tope de ganadores y los candados contra varias cuentas.
- El 🎁 en las tarjetas del calendario.
- Los avisos "un partido que votaste tiene premio" y "tu premio vence pronto".
- Premios por jornada, o por el ranking del concurso.
- Avisos para la tienda: no tiene bandeja (ver "Organizaciones: publicar y
  verificar").
- Una lista de premios en el Panel Admin. Hoy el admin los apaga todos con el botón
  de Panel Admin → Premios, o los de una tienda quitándole la verificación.
- Editar un premio, y "premios en juego" en "Mis premios".

## Roster de jugadores (plantilla de Excel)

Reemplaza el flujo real de la liga ("le mando el Excel al equipo por WhatsApp y
luego lo capturo a mano") por una plantilla que se genera y se vuelve a subir
dentro de la plataforma, sin quitar el alta manual que ya existía.

### Un roster es un documento, no un perfil

**Decidido por Alfredo el 2026-12-29.** Un roster es un documento que el equipo
sube para que la liga identifique a sus jugadores en una temporada. Un jugador
es un renglón de ese documento: información, no un perfil. De ahí salen tres
reglas:

- **No hay traspasos ni transferencias, y no se van a construir.** Quien cambia
  de equipo simplemente ya no aparece en el roster de la temporada siguiente, y
  su equipo nuevo lo captura en el suyo, como un renglón nuevo. La app no
  relaciona un renglón con el otro.
- **No va a haber un perfil por jugador** que lo siga de temporada en temporada
  ni de equipo en equipo. La tarjeta es la de un renglón de un roster (ver "Qué
  se publica de un roster, y qué no").
- **Nadie toma un jugador por su id.** Toda ruta que toca a un jugador comprueba
  primero que esté, o haya estado, en el roster del equipo y la rama de los que
  se habla. La tarjeta, que no dice de cuál, comprueba que su roster sea público
  o que quien la pide lo vea en su panel.

**Lo que había, y se quitó ese día (PD-55).** Al revisar los permisos de un
equipo apareció `POST …/roster/:playerId/move`, que cerraba la membresía de un
jugador y le abría otra. Ninguna pantalla la usaba, pero estaba viva, y tomaba a
**cualquier** jugador por su id: comprobaba que quien la pedía administrara el
equipo y la rama de destino, y nunca de quién era el jugador. Cualquier cuenta
puede registrar una liga, así que cualquier cuenta podía llevarse a un jugador
de otra liga, y la respuesta traía su CURP y su fecha de nacimiento. No era lo
que un equipo comparte con su liga: eran todos los rosters de la plataforma, uno
por uno. Se encontró leyendo el código. Usarla dejaba rastro —el jugador salía
del roster de su equipo y aparecía en otro—, y en producción no se ha buscado.

La misma pregunta faltaba en dos lugares más, con menos daño: anotarle a mano
las estadísticas a un jugador, y ponerlo en una jugada. Ahí solo se comprobaba
que el jugador existiera, y el box score —que es público— contestaba con su
nombre, aunque su roster fuera privado. Ahora los tres piden lo mismo que ya
pedía el pase de lista: una membresía en ese equipo y esa rama, vigente o
cerrada, para que a quien ya se fue se le pueda corregir el partido que jugó.

### Modelo

El roster vive en **equipo + rama, dentro de un torneo** (`player_team_memberships`,
`config/schema/03-organizations-and-players.js`): `branch_id` dice en qué rama/categoría juega el jugador, y
`tournament_id` se guarda explícito (se deriva de `branches.category_id →
categories.tournament_id`, pero se duplica en la fila porque el roster "vive
dentro de un torneo"). Dar de baja a un jugador no lo borra: cierra su membresía
(`end_date`), y el roster sigue diciendo quién estaba el día de cada partido.
`players` tiene ahora una columna **`curp`** (opcional), que
sirve como clave para no duplicar a un jugador al re-subir la plantilla.

Requisito previo: el equipo debe estar **inscrito en la rama** (`branch_teams`,
inscripción explícita, no se infiere de que ya tenga partidos programados) — lo
exige el middleware `branchTeamOwnerRequired` (`middleware/ownership.js`), que
deja pasar tanto al dueño/miembro de la liga como al dueño/miembro del equipo.

### Dos formas de armar el roster (conviven, `routes/players.js`)

1. **Alta manual, jugador por jugador** — `POST /api/players/branches/:branchId/teams/:teamId/roster`, formulario en `BranchRosterModal.jsx`. Existía desde antes; ahora también acepta CURP.
2. **Plantilla de Excel**:
   - `GET .../roster/template` — genera el `.xlsx` con **exceljs** (nueva dependencia del backend). Es la única librería del proyecto que puede *escribir* imágenes dentro de un Excel — `xlsx`/SheetJS, que ya se usa para leer los Excel de partidos en `manage/matchImport.js`, no puede. Incrusta el logo real de la liga y del equipo (bajados de Cloudinary) más un membrete con Liga/Torneo/Categoría/Rama/Equipo. Columnas: Nombre\*, Apellido\*, Fecha de nacimiento, Posición, Número, CURP, Foto (URL).
   - `POST .../roster/import` — sube la plantilla llena. Ubica la fila de encabezados aunque el membrete esté arriba, y **solo agrega a los jugadores que no estén ya** en el roster activo de esa rama (compara por CURP si vino, si no por nombre+apellido) — nunca borra a nadie. Responde `{ imported, skipped, skippedRows, warnings, warningRows }`, mismo formato que el import de partidos.
   - `PATCH .../roster/:playerId` — edita foto, CURP, fecha de nacimiento, posición o número de un jugador ya en el roster.

### Foto del jugador

La plantilla trae una columna "Foto (URL)" — un link, no un archivo. Además,
cada jugador en `BranchRosterModal.jsx` tiene un botón "+ Foto" que sube la
imagen por `POST /api/upload` (Cloudinary, el mismo endpoint que los logos) y la
guarda con el `PATCH` de arriba.

**Limitación conocida, a propósito**: si el equipo pega una foto directo en una
celda del Excel (en vez de escribir una URL), esa imagen **no se importa**. En
formato `.xlsx` las imágenes "flotan" sobre la hoja sin quedar amarradas a una
fila, así que no hay forma confiable de saber a qué jugador pertenece cada una
al leer el archivo de vuelta — por eso la foto se resuelve con URL + botón de
subida, nunca leyendo imágenes pegadas en el Excel.

### Frontend

`components/BranchRosterModal.jsx` (se abre con "Roster" en la fila de un equipo
inscrito, en Equipos de una rama del panel de la liga,
`components/league/LeagueBranchSection.jsx`): sección "Descargar
plantilla / Subir plantilla llena" con el resumen de la importación, campo CURP
en el alta manual, botón de foto por jugador. `api/client.js`:
`downloadBranchRosterTemplate`, `importBranchRoster`, `updateBranchRosterPlayer`.

### Fuera de esta versión / pendiente

- ~~El modal y los endpoints de roster **por equipo sin rama**~~ — **borrados
  (septiembre 2026)**, y no eran código muerto como decía este README: el panel
  de la liga tenía un botón "Roster" vivo por equipo que abría `TeamRosterModal`.
  El problema de fondo era el alta: `player_team_memberships.branch_id` es
  nullable (se agregó por `ALTER`, sin `NOT NULL`), así que ese `POST` daba de
  alta al jugador con `branch_id = NULL`, y **las cuatro** consultas del modelo
  actual filtran por `ptm.branch_id` — el jugador no aparecía en el roster de
  ninguna rama, ni en la plantilla de Excel, ni en el conteo de "tus planteles".
  El `GET` obsoleto sí lo mostraba (no filtra por rama), lo que completaba el
  engaño: quien lo daba de alta lo veía ahí y suponía que había quedado bien.
  Se borró el botón en vez de repuntarlo porque **el camino correcto ya existía
  en la misma pantalla**: en el árbol Torneo → Categoría → Rama, cada equipo
  inscrito en una rama tiene un chip "roster" que abre `BranchRosterModal` de esa
  rama (hoy, el botón "Roster" de su fila en Equipos de la rama). La liga no
  perdió nada; solo dejó de haber una entrada que producía
  jugadores huérfanos. Se fueron con él `TeamRosterModal.jsx`, los tres endpoints
  obsoletos de `players.js` (`GET`/`POST /teams/:id/roster` y
  `POST /:playerId/move-to-team/:id`, este último sí sin usar) y sus tres
  funciones en `api/client.js`.
  **Las membresías huérfanas que ya existan siguen ahí**: no se pueden crear
  nuevas, pero las viejas siguen invisibles. Dos scripts para eso:
  `find-orphan-roster-players.mjs` las lista (solo lectura) y
  `delete-orphan-roster-players.mjs` las borra — **simula por defecto**, sin
  `--confirm` no escribe nada. El borrado no es un `DELETE` de una línea a
  propósito: otras tablas apuntan a `players(id)` con `ON DELETE CASCADE`, así
  que la fila del jugador se borra **solo** si no queda referenciada en ningún
  otro lado — otra membresía con rama, estadísticas de partido, o haber
  reclamado su perfil (`players.user_id`). Si tiene aunque sea una, se borra nada
  más la membresía rota y el jugador se queda. **Ya se corrió (2026-09-17)**:
  encontró una sola membresía huérfana (ZHAMIS TOLEDO, equipo BULLDOGS), sin
  ninguna otra referencia, así que se fue con todo y su fila en `players`. Ver
  `docs/CHANGELOG.md`.
- ~~No hay endpoint para **quitar** a un jugador del roster~~ — **hecho
  (septiembre 2026)**: `DELETE /api/players/branches/:branchId/teams/:teamId/roster/:playerId`,
  con botón "Quitar" en `BranchRosterModal`. Tiene dos comportamientos porque
  confundirlos ensucia el historial del jugador: por default **da de baja**
  (cierra la membresía, y el paso por el equipo queda en el registro del
  equipo: el roster del partido sigue diciendo quién estaba ese día. En
  público no se nota, porque la tarjeta ya no lleva historial —ver "Qué se
  publica de un roster, y qué no"—), y con `?hard=true` **borra sin dejar
  rastro**, para el alta mal capturada — ese es el caso que la casilla "Fue un
  error de captura" prende en el diálogo. En el modo `hard`, si al jugador no le
  queda ninguna otra referencia se borra también su fila en `players`, para no
  dejar otro jugador huérfano invisible; y **solo** si está limpio en las tablas
  que lo referencian con `ON DELETE CASCADE` y no ha reclamado su perfil — mismo
  criterio que `scripts/delete-orphan-roster-players.mjs`. Ya **no** se revisa el
  padrón ni el libro de cuotas de ningún club: desde la separación esas tablas no
  cuelgan de `players`, así que esto no puede tocar la cobranza de nadie. Siempre
  acotado a este equipo + esta rama: si está dado de alta en otra rama, ahí se
  queda.
- La deduplicación al re-subir solo compara contra el roster **de esa misma rama** — un jugador puede quedar duplicado a propósito si se da de alta por separado en otra rama o equipo (mismo comportamiento que el alta manual, que siempre crea un jugador nuevo).
- Credencial digital de jugador con QR (ver "Roadmap de producto" más abajo): el roster ya existe con este nivel de detalle, la credencial/QR todavía no.

## Roster público y pase de lista

**Decidido y construido el 2026-09-20.** Es lo que le da pantalla propia al
visor, que era el pendiente que dejó abierto el modelo de roles. Las dos
mitades corren: el **roster público** —primera superficie pública donde se ve
quién juega, porque hasta ese día las públicas eran liga, torneo, calendario,
partido y la tarjeta del jugador— y el **pase de lista** encima de esa misma
lista. Su verificación está en `docs/CHANGELOG.md`.

Esta sección es la primera mitad. La segunda —el mismo patrón aplicado a la
captura de lo que pasa en el campo— está en "Estadísticas por jugada".

### Un botón, dos funciones

La liga publica sus rosters. En la vista pública del partido, cada equipo
ofrece **Roster**: quien llega de fuera ve a los participantes de ese equipo en
esa rama; quien tiene el permiso `asistencia` ve la misma lista **con el pase
de lista al lado**. No son dos pantallas ni dos botones: es la misma lista, y
lo que cambia es si se puede marcar.

Que el roster se abra **desde el partido** es lo que hace que el mismo botón
sirva para las dos cosas. La asistencia es a un partido; un roster suelto, sin
partido en contexto, no tiene a qué marcarle nada.

### Qué se publica, y quién lo decide

Lo que manda es la regla 7 de `CLAUDE.md`, y esta pantalla es justo la que esa
regla describe: **nombre, número y posición**. `curp` y `birth_date` no salen
nunca, y el endpoint nombra sus columnas una por una en vez de `SELECT *`, como
ya hace `GET /players/:id/card`.

**La decisión se toma al crear la categoría**, no después y no en un ajuste
escondido. Ahí se pregunta si los rosters de esa categoría son **públicos o
privados** y, si son públicos, **con foto o sin foto**. Es el lugar correcto
porque una categoría *es* un corte de edad y de nivel: quien la está creando
sabe en ese momento si está armando la Infantil o la Mayor, y es justo cuando
la pregunta significa algo. Preguntarlo por equipo obligaría a acertarle
veinte veces a la misma decisión.

Dos columnas nuevas en `categories`, las dos **apagadas por default**:

| Columna | Qué decide |
|---|---|
| `roster_public` | Si el roster de esa categoría sale en público |
| `roster_photos` | Si además puede salir la foto |

**El equipo puede bajar el techo, nunca subirlo.** La categoría fija hasta
dónde se permite; `branch_teams.show_photos` deja que un equipo apague la suya
aunque la categoría la permita. La foto se publica solo si las dos están de
acuerdo:

```sql
categories.roster_photos AND COALESCE(branch_teams.show_photos, TRUE)
```

Nulo significa "sigue a la categoría", y por eso un equipo que nunca tocó nada
no bloquea a su liga. Lo que **no** existe es la operación contraria: ningún
equipo puede encender lo que su categoría dejó apagado. Así la regla 7 se
sostiene —el equipo conserva el veto sobre las caras de sus jugadores— sin que
la liga tenga que perseguir a veinte equipos para publicar un programa de mano.

> **Esto corrige la regla 7, no la contradice.** Decía que la foto la habilita
> el equipo, y sigue siendo cierto: lo que se agrega encima es un techo de la
> liga, que solo puede quitar permiso, nunca darlo.

### La nota que va en esa pantalla

La pregunta se acompaña de una recomendación nuestra, no de una prohibición.
La liga decide; nosotros decimos lo que sabemos:

> **Recomendación de CFBAMX.** Si esta categoría es de menores de edad, te
> sugerimos dejar el roster privado. Publicar el nombre, el número y la cara de
> un menor en una página abierta no le aporta nada a la competencia y sí lo
> expone fuera de la cancha. Lo que el proceso de competencia sí necesita
> —quién está inscrito, quién asistió, quién es elegible— la liga y el equipo
> ya lo ven sin que nada de eso sea público.

Va como recomendación y no como candado por la regla 10: la liga conoce su
torneo y sus familias, y una plataforma que decide por ella se equivoca en
cuanto aparece el caso que no previó. Lo que sí hacemos es que el default
—apagado— sea el que no lastima a nadie si la pregunta se contesta a las
prisas.

**La asistencia NO es pública**, ni marcada ni sumada, encienda la categoría lo
que encienda. Son faltas de gente que en buena parte es menor de edad, y
publicarlas es exactamente lo que la regla 7 existe para no hacer.

### El pase de lista

Dos estados y nada más: **presente** y **ausente**. Y un tercero que no se
guarda porque es la ausencia de fila: **sin pasar lista**.

> **"Sin pasar lista" no es "faltó", y de esa diferencia cuelga todo.** Si el
> visor no llegó, nadie faltó. Guardar solo dos estados obligaría a inventar
> uno de los dos para los partidos que nadie capturó, y la liga acabaría
> castigando a quien no debía. Por eso la fila **no existe** hasta que alguien
> pasa lista, y el acumulado reporta las tres cifras por separado.

Nada de "justificado" ni de "no uniformado": un justificado no es un hecho que
el visor observe en la cancha, es una decisión que alguien toma, y esa decisión
es de la liga.

### Lo que la plataforma no hace

**Registramos la actividad; la regla es de la liga.** Nadie aquí calcula si un
jugador es elegible para playoffs, ni bloquea una alineación, ni pinta a nadie
en rojo. Se entrega el conteo —presentes, ausentes, sin marcar— y la liga
aplica el criterio que tenga, que además cambia de liga en liga y de temporada
en temporada. Una plataforma que ejerce la regla se equivoca en cuanto la liga
la cambia, y encima se vuelve responsable de una decisión que no le toca.

### Modelo

Tabla propia, `match_attendance`:

```sql
CREATE TABLE IF NOT EXISTS match_attendance (
  id                SERIAL PRIMARY KEY,
  match_id          INTEGER NOT NULL REFERENCES matches(id)  ON DELETE CASCADE,
  player_id         INTEGER NOT NULL REFERENCES players(id)  ON DELETE CASCADE,
  team_id           INTEGER NOT NULL REFERENCES teams(id)    ON DELETE CASCADE,
  status            TEXT NOT NULL CHECK (status IN ('present','absent')),
  marked_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  marked_at         TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(match_id, player_id)
)
```

**Por qué no es una columna de `player_match_stats`**, que ya está indexada por
el mismo par (jugador, partido):

- Ahí la ausencia de fila significa "nadie capturó estadísticas". Meter la
  asistencia obligaría a crear filas de puros ceros para decir "vino", y
  entonces "0 yardas" dejaría de distinguirse de "no jugó".
- Son dos actos distintos, capturados por gente distinta y en momentos
  distintos: el pase de lista es antes del partido y siempre ocurre; las
  estadísticas son después y casi nunca.
- La asistencia necesita saber **quién la marcó y cuándo**, porque de ella
  cuelga una decisión. `player_match_stats` no guarda ninguna de las dos cosas.

**El acumulado no se guarda, se suma** (regla 4). No hay ningún
`games_attended` en ninguna tabla: presentes, ausentes y sin marcar salen de
contar filas contra los partidos de esa rama en los que jugó ese equipo. Un
pase de lista corregido corrige el acumulado solo.

**Corregir es sobrescribir**, no un libro append-only: `UNIQUE(match_id,
player_id)` con `ON CONFLICT DO UPDATE`, y `marked_by_user_id` / `marked_at` se
quedan con quien lo dejó así. No es dinero y no lleva la maquinaria de la regla
5. Si algún día una liga disputa una asistencia esto no alcanza y habrá que
agregarle historial — queda escrito para no descubrirlo en ese momento.

**Quién aparece en la lista**: el roster de ese equipo en esa rama **vigente a
la fecha del partido**, no el de hoy. Un jugador dado de baja en octubre sí
estaba en el partido de septiembre, y su fila de asistencia se queda donde
está. La fecha se compara en hora de México, como el resto de las altas y bajas
del roster — y no es cosmético: `matches.match_date` guarda un ISO en UTC, así
que un partido de las 6 pm se cuenta al día siguiente si se corta en UTC (ver
`fechaDelPartidoMx` en `utils/sqlDates.js`).

> **Solo se filtra por `end_date`, y la asimetría es deliberada** (decidido al
> construirlo, 2026-09-20). Las dos fechas de `player_team_memberships` no
> significan lo mismo:
>
> - `end_date` es un **acto**: alguien entró a la pantalla y dio de baja a esa
>   persona ese día. Es un hecho sobre la temporada, y se respeta.
> - `start_date` es **cuándo se capturó la fila**. Nace con `DEFAULT` la fecha
>   de hoy y ninguna pantalla la pregunta nunca. Filtrar por ella sería tratar
>   "el día que lo tecleamos" como "el día que llegó al equipo".
>
> Y no es teórico: aquí el roster se captura tarde, con el torneo empezado. Con
> el filtro de arriba, una liga que sube su roster en noviembre vería la lista
> **vacía** en todos los partidos anteriores y no podría pasar lista en ninguno
> — justo la lectura ("no hay jugadores") que esta sección existe para no
> producir. Dejar de más a alguien que llegó después cuesta un renglón marcado
> "sin pasar lista", que no es "faltó". Los dos errores no cuestan lo mismo.
>
> El día que `start_date` sea un dato que alguien declare, y no el reloj del
> servidor, el filtro se aprieta sin migrar nada (regla 4).

**Y aparece siempre quien ya tenga fila de asistencia en ese partido**, pase lo
que pase con su membresía. Sin eso, dar de baja a alguien borraría de la
pantalla una marca que sigue existiendo en la base: el dato quedaría vivo e
invisible, que es la peor de las dos opciones.

**La marca es del equipo que la puso, y solo sale en la lista de ese equipo**
(2026-12-06). Un jugador tiene una sola fila por partido (`UNIQUE(match_id,
player_id)`), y casi siempre eso basta: juega de un lado. Lo rompe un mismo
jugador con membresía en dos equipos de la misma rama que después se enfrentan.
Hoy eso ya no se puede armar —su equipo nuevo lo captura como un renglón nuevo—,
pero la ruta que movía jugadores, quitada el 2026-12-29, lo dejaba así, y la
regla se queda porque es la correcta. Pablo está de baja en ALFA y activo en
BETA; en el partido ALFA contra BETA, BETA lo marca presente. Hasta ese día, esa marca aparecía **también en la lista de
ALFA**, porque la regla de arriba preguntaba "¿tiene fila en este partido?" sin
preguntar de qué equipo; ALFA no la podía quitar, y si lo marcaba ausente
**sobrescribía la de BETA**, que pasaba a verle una falta a alguien que sí jugó
con ellos. Por eso:

- La lista de un equipo, el resumen del partido y el acumulado leen solo las
  marcas **de ese equipo**.
- Un envío nunca sobrescribe la marca que puso el otro equipo: ese renglón se
  ignora, como el de un jugador que ya no está en el roster, y sale en
  `ignoradas`.

Queda un caso, y se dejó así a propósito: si la lista vieja de ALFA llega
primero —una captura sin señal hecha antes de la baja—, la marca es de ALFA y
BETA no la puede pisar. Se ve en la lista de ALFA, y quitarla es mandar la de
ALFA sin él. Decidir quién se queda con la marca por la fecha de la baja
obligaría a escoger un ganador el mismo día del cambio, cuando las dos
membresías están vigentes; que nadie pise lo que capturó otro no obliga a
escoger nada.

**Un partido sin equipos vinculados no se puede pasar lista.**
`matches.home_team_id` y `away_team_id` son nullable: un partido cuyo nombre no
coincide con ningún equipo no sabe de qué equipo habla. Ahí la pantalla tiene
que decir que falta conectar los equipos y cómo —desde el panel de la liga,
editando el partido y eligiéndolos de la lista (ver "Un partido y sus
equipos")— y no ofrecer una lista vacía que se lea como "no hay jugadores".

### Quién marca y quién ve

Un permiso nuevo, `asistencia`, en el catálogo de `utils/orgRoles.js`:

| Tipo | Rol | `asistencia` |
|---|---|---|
| Liga | `owner` | ✅ |
| Liga | `admin` | ✅ |
| Liga | `editor` (visor) | ✅ |
| Liga | `treasurer` | ❌ |
| Equipo | todos | ❌ escribir · ✅ leer lo suyo, vía `ver` |

**No hace falta un "actuar como visor".** El emprendedor que registró la liga a
veces pasa lista él mismo, y no tiene por qué crear una segunda cuenta ni
cambiarse de rol para eso: su rol de dueño **ya trae** el permiso. Un rol no es
un disfraz que uno se pone; es lo que uno puede. Es también por qué el permiso
se llama `asistencia` y no "ser visor".

Del lado del equipo, leer la asistencia de los suyos cae en `ver`, la línea
base — **incluido el coach**, que es justo quien necesita saber a quién le
falta antes de que sea tarde. No cae en los dos dominios que `ver` nunca
arrastra (`cuotas_club` y `cobranza_liga`): la asistencia es del dominio
torneo, como el roster. Un equipo ve **lo suyo** y nunca el pase de lista del
rival.

### Endpoints

| Método | Ruta | Quién |
|---|---|---|
| `GET` | `/api/leagues/matches/:matchId/teams/:teamId/roster` | **Público** — recortado por la regla 7 |
| `PUT` | `/api/players/branches/:branchId/teams/:teamId/photos` | **Solo el equipo.** Su veto sobre la foto |
| `GET` | `/api/players/matches/:matchId/attendance` | Permiso `asistencia` de la liga, o `ver` del equipo (solo su lado) |
| `PUT` | `/api/players/matches/:matchId/attendance` | Permiso `asistencia` |
| `GET` | `/api/players/branches/:branchId/teams/:teamId/attendance` | El acumulado. Liga y equipo |

**Los dos primeros cuelgan del PARTIDO y no de la rama**, aunque un roster viva
a nivel rama: es lo que hace que el mismo botón sirva para las dos cosas, y es
lo que permite contestar la pregunta correcta —quién estaba en el roster **ese
día**—. El pase de lista vive en `players.js`, junto al roster por rama y a
`/matches/:id/stats`, que ya estaba ahí.

**El público no vive bajo un prefijo `/public`**, como decía el plan: esta app
no tiene tal prefijo. Su superficie pública son los endpoints de
`routes/leagues.js` sin `authRequired`, y el vecino natural de este es
`/leagues/branches/:branchId/standings`, que ya filtra por `l.is_public` igual.
Responde **404 y no 403** a un roster privado, por la misma razón que la
tarjeta del jugador: desde afuera no se debe poder distinguir "existe pero no
te lo muestro" de "no existe".

**El roster público muestra quién está hoy** (`end_date IS NULL`). La otra
pregunta —quién estaba vigente **a la fecha del partido**— la necesita el pase
de lista y llega con él, no antes: hoy no hay nada que la consuma.

**El veto del equipo es la única guarda que deja fuera a la liga**
(`branchTeamPhotoRequired`, en `middleware/ownership.js`). La categoría ya es
el techo y esa sí la administra la liga; si además pudiera tocar `show_photos`
tendría las dos llaves y el veto no existiría. Del lado del equipo el permiso
es `roster`: quien da de alta al jugador y le sube la foto es quien decide si
esa foto sale.

**El estado de publicación viaja con el roster privado**, no en un endpoint
aparte: `GET /players/branches/:b/teams/:t/roster` responde además
`visibility` —los tres valores crudos más la conclusión ya resuelta— porque es
la misma pantalla la que lo pinta, y ahí es donde alguien está a punto de subir
una foto. `GET /leagues/matches/:matchId` trae `roster_public` por lo mismo:
con un booleano se decide si el partido ofrece el botón, y pedirlo aparte
obligaría a cargar la pantalla dos veces.

**La regla vive en `utils/rosterVisibility.js`**, puro y sin `db`, por la misma
razón que `orgRoles.js`: es lo que decide si la cara de un menor sale en una
página abierta, así que tiene que poder probarse sin Postgres. Lo usan las tres
rutas y, en su versión de SQL (`fotoSePublicaSql`), la tarjeta del jugador.

**El `PUT` recibe la lista completa de un equipo, no un jugador a la vez.** Un
pase de lista se hace de un jalón y con la cancha enfrente; mandar cuarenta
llamadas sueltas deja la mitad capturada cuando se cae el internet del campo,
que es justo donde esto se va a usar. Recibir la lista entera lo vuelve además
idempotente de nacimiento, que es lo que pide la cola de envío de "Capturar sin
señal" — el pase de lista ocurre en la cancha y tiene que funcionar sin datos. Va como **una sola sentencia** con
`INSERT … ON CONFLICT`, por la regla de que una transacción no se reparte entre
varias llamadas.

### Antes de darlo por hecho

Las dos cosas que este proyecto ya aprendió a la mala aplican enteras aquí:

- Suite e2e contra una rama de Neon, con datos que **no** invente el mismo
  código que se está probando: un roster con bajas a media temporada, un
  partido sin equipos vinculados y un pase de lista corregido dos veces.
- La pantalla, abierta en el navegador con los tres papeles —público, visor y
  coach— antes de decir que quedó.

**Lo segundo se hizo entero; lo primero, no.** Las dos mitades se verificaron
en el navegador contra la rama de Neon, con un roster real de ONEFA sembrado
con sus casos feos —una baja a media temporada, un jugador sin número, y los
dos equipos del mismo partido en distinto estado, uno publicando fotos y el
otro con el veto puesto— y con los tres papeles: público sin sesión, visor y
coach. El detalle está en el CHANGELOG.

Lo que **no** hay es suite e2e propia. Las 34 pruebas nuevas cubren las dos
reglas puras (`utils/rosterVisibility.js` y `utils/attendance.js`) y no las
rutas, como todo `routes/`. Las rutas se probaron a mano contra la rama de Neon
—los cinco casos del `PUT`, las cuatro fronteras de permiso— y eso está
anotado, pero no corre solo. Es el candidato natural a cuarta suite e2e.

**La rama `desarrollo-local` de Neon se quedó con esos datos a propósito**: la
categoría COLEGIAL UNIVERSITARIO publica su roster con foto, el equipo 21 la
deja pasar, el 17 la veta, y hay dos pases de lista capturados en los partidos
603 y 619. Es el punto de partida de "Estadísticas por jugada", que se captura
desde la misma pantalla.

Para volver a abrir el pase de lista desde el navegador hace falta un usuario
con el permiso, y en esa rama se hace con una línea —el rol `editor` de una liga
es el visor:

```sql
INSERT INTO organization_members (organization_id, user_id, role)
SELECT organization_id, <tu_user_id>, 'editor' FROM leagues WHERE slug = 'onefa';
```

## Estadísticas por jugada

**Decidido y construido el 2026-09-20.** Es el mismo patrón que el pase de
lista y el tercer botón de la vista pública del partido: **Estadísticas** le
muestra el box score a cualquiera, y a quien tiene el permiso `estadisticas` le
abre el panel de captura. Lo que cambia es el modelo, y aquí sí había estándar
que no valía la pena reinventar.

**Al público, el botón le aparece solo cuando hay algo que ver** (desde el
2026-10-19). Antes salía en todo partido con rama y sus dos equipos, y quien
llegaba de fuera abría una página que decía "Todavía no hay estadísticas de
este partido". Ahora el partido trae `has_box_score` —la misma cascada del box
score, resuelta al leer dentro de `GET /leagues/matches/:matchId`— y el botón
sale cuando el box score tiene al menos un renglón. No cuentan una sesión
reclamada y vacía, ni las jugadas de una sesión que no es la buena, ni las de
solo anotaciones sin totales tecleados: en los tres casos la página seguiría
vacía. Quien tiene el permiso `estadisticas` lo sigue viendo siempre, porque
tiene que poder entrar **antes** del partido a presionar "Preparar partido", que
es justo cuando todavía no hay nada capturado.

**Los totales a mano también se teclean aquí** (decidido por Alfredo el
2026-10-19). Quien puede capturar ve "Teclear totales a mano": el mismo
formulario de "Estadísticas" en el panel de la liga (el menú "⋯" de cada partido)
—equipo, jugador y sus
números— con los rosters que la pantalla ya bajó para la captura, nombre y
número y nada más. Así el visor, que es quien anota las estadísticas de una
liga, tiene las dos formas en su pantalla; antes ese formulario solo se abría
desde el panel, que a él le decía "No tienes permiso". Los totales pasaron a
pedir `estadisticas` en vez de `marcadores`: son estadísticas, no el marcador,
y hoy los dos permisos los tienen los mismos tres roles, así que nadie ganó ni
perdió acceso. Dos cosas que conviene saber:

- Se ven en el box score solo cuando el partido no tiene una captura por
  jugada que derive (la cascada de abajo). Si la tiene, la pantalla lo dice
  junto al botón, antes de que alguien teclee números que no se van a ver.
- Necesitan señal: van directo al servidor, no a la cola sin señal. Sin
  conexión el botón no aparece.

Corre completo: las tres tablas, el permiso, los seis endpoints, la derivación
del down, el box score en cascada, el panel del visor en
`/partidos/:matchId/estadisticas` y su despachador en la cola sin señal.
Verificado de punta a punta contra Postgres (`backend/tests/plays.e2e.mjs`, 68
comprobaciones) y con el modo avión prendido contra la compilación real.

### Lo que ya existe afuera, y qué se toma de cada cosa

Se buscó antes de diseñar. Hay cuatro referencias y **ninguna se adopta
entera** — cada una aporta una cosa distinta:

| Referencia | Qué es | Qué se toma |
|---|---|---|
| **NCAA Football Statisticians' Manual** | El reglamento de **cómo se acredita** cada estadística. No es un formato de datos | Las reglas de acreditación, tal cual |
| **SportsML 3.1** (IPTC) | Vocabulario XML abierto con el diccionario de estadísticas de fútbol americano | Los **nombres** de los campos |
| **StatCrew / Genius Sports XML** | El formato de intercambio de facto del fútbol colegial de EE. UU. | La forma del archivo, si algún día hay que exportar |
| **nflfastR / nflverse** | Diccionario abierto de play-by-play, documentado y consultable | Qué columnas tiene una jugada en la práctica |

**El manual de la NCAA es el que de verdad importa aquí**, porque ONEFA juega
con reglas NCAA: las reglas de acreditación no hay que inventarlas ni
discutirlas, ya están escritas. Dos ejemplos de lo que resuelve y que nadie
adivinaría solo:

- Un pase tirado a propósito al suelo (*intentional grounding*) **no** cuenta
  como intento de pase. Se le acredita al pasador un **acarreo** con la pérdida
  hasta el punto de la falta.
- La yarda perdida en una captura se **parte entre los dos taqueadores**, y si
  el número es impar el reparto lo decide el estadístico oficial.

Escribirlo aquí es lo que evita que alguien "arregle" esa aritmética más
adelante creyendo que es un bug.

De **SportsML** se toman los nombres y nada más: `passes-attempts`,
`passes-completions`, `rushes-attempts`, `rushes-yards`, `receptions-total`,
`field-goals-made`, `extra-points-made`, `touchdowns-passing`… Adoptar su XML
completo sería absurdo —son cientos de atributos, la mayoría para prensa
deportiva profesional— pero nombrar nuestras columnas como él las nombra hace
que exportar algún día sea un mapeo y no una traducción.

### La jugada es el átomo

Se captura **jugada por jugada**, y el box score se deriva de ahí. No es la
opción barata y se eligió a propósito:

- **Es lo que de verdad pasa en el campo.** El visor ya lleva la jugada en
  papel; el panel sustituye ese papel, no le agrega trabajo nuevo.
- **Es lo único que responde "quién anotó"**, que es justo lo que la hoja de
  visoría necesita y lo que las 16 columnas de contadores de hoy nunca van a
  poder contestar.
- **Todo lo demás se deriva.** Yardas, intentos, porcentajes, líderes: nada de
  eso se guarda, se suma. Es la regla 4 aplicada a estadísticas.

Dos tablas. La jugada, y quién participó en ella:

```sql
CREATE TABLE IF NOT EXISTS match_capture_sessions (
  id                 SERIAL PRIMARY KEY,
  match_id           INTEGER NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  capture_level      TEXT NOT NULL,   -- scoring · offense · full
  claimed_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  claimed_at         TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  released_at        TIMESTAMP,
  is_authoritative   BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE IF NOT EXISTS match_plays (
  id                SERIAL PRIMARY KEY,
  match_id          INTEGER NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  session_id        INTEGER NOT NULL REFERENCES match_capture_sessions(id) ON DELETE CASCADE,
  client_play_id    TEXT NOT NULL,           -- UUID que nace en el celular
  sequence          INTEGER NOT NULL,        -- orden de captura, NO identidad
  drive_number      INTEGER NOT NULL,        -- la serie: agrupa, no hace falta tabla
  period            TEXT NOT NULL,           -- '1'..'4', 'OT1'…
  clock             TEXT,                    -- solo en la 1a jugada de la serie
  offense_team_id   INTEGER NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  down              INTEGER,                 -- se DERIVA; solo se guarda si se corrigió
  distance          INTEGER,                 -- idem
  yard_line         INTEGER,                 -- solo en la 1a jugada de la serie
  play_type         TEXT NOT NULL,           -- rush · pass · kickoff · punt ·
                                             -- field_goal · extra_point ·
                                             -- two_point · penalty · kneel · spike
  yards_gained      INTEGER NOT NULL,        -- cero es un valor, no un hueco
  points            INTEGER NOT NULL DEFAULT 0,
  scoring_team_id   INTEGER REFERENCES teams(id) ON DELETE SET NULL,
  notes             TEXT,
  created_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at        TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(match_id, client_play_id)
);

CREATE TABLE IF NOT EXISTS play_participants (
  id        SERIAL PRIMARY KEY,
  play_id   INTEGER NOT NULL REFERENCES match_plays(id) ON DELETE CASCADE,
  player_id INTEGER NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  role      TEXT NOT NULL,   -- passer · rusher · receiver · tackler · assist ·
                             -- sack · interceptor · fumbler · recoverer ·
                             -- kicker · punter · returner
  yards     INTEGER,
  UNIQUE(play_id, player_id, role)
);
```

**La identidad es `client_play_id`, no `(match_id, sequence)`**, porque esto se
captura sin señal y `sequence` la asigna el dispositivo: dos dispositivos
empiezan los dos en 1. El porqué completo, y todo lo demás que el modo sin
señal impone, está en "Capturar sin señal".

**`yards_gained` quedó `NOT NULL`, y el borrador de arriba lo tenía nulable.**
Se cambió al construirlo, por lo que dice la jugada mínima tres párrafos más
abajo: *cero es un valor, no un hueco*. Un NULL ahí se suma como cero al
derivar el box score, y entonces "no se capturó" y "no avanzó" dejan de
distinguirse — que es justo la confusión que esa regla existe para impedir. El
validador ya lo exigía; esto es lo que la base no puede dejar pasar por su
cuenta. Los tres `CHECK` (nivel, tipo de jugada y papel) se construyen desde
las listas de `utils/plays.js`, como los roles y los estados de asistencia:
regla 6, la base no puede aceptar un valor que el código no conozca.

**Por qué `play_participants` aparte y no doce columnas de jugador en la
jugada.** Un pase completo con captura tiene pasador, receptor y dos
taqueadores; un acarreo tiene uno. Doce columnas nulables obligan a leer todas
para saber cuáles vienen llenas, y cada estadística nueva es una columna más. En
una tabla de participantes, "intentos de pase de fulano" es contar filas con
`role = 'passer'` — que es exactamente la forma que tienen los nombres de
SportsML.

### Qué tan fina es la jugada mínima

**Decidido el 2026-09-20**, y no por lo que es barato sino por cómo se lleva
esto de verdad. Lo que se fue a ver antes de decidir:

- En la **NCAA** el play-by-play completo **no lo hace una persona**: es una
  cuadrilla de tres —quien identifica al jugador, quien narra la jugada y quien
  la teclea—. Pedirle eso a un visor solo es pedirle el trabajo de tres.
- Las guías para **preparatoria** recomiendan lo contrario de lo que suena
  profesional: *"para la mayoría de los programas, capturar resultado por
  jugada es demasiado fino; lleva los totales de cada jugador **por serie**"*, y
  ofrecen una hoja de **11 columnas que una sola persona puede manejar**.
- La **estadística defensiva es la que rompe la captura en vivo**. La
  recomendación de todos lados es la misma: primero taqueos y capturas, los
  balones sueltos entre series.
- **SnapStat**, hecho por un papá que capturó más de cien partidos, tomó la
  decisión que más dice: el **reloj se captura 10–15 veces por partido, no
  120** — nada más en los cambios de posesión.

La conclusión que sale de ahí es una sola: **lo que cuesta capturar no son las
jugadas, son los campos que obligan a mirar a otro lado.** Quién llevó el balón
y cuántas yardas ganó lo ve la misma persona que está siguiendo la jugada. Quién
taqueó hay que buscarlo en el montón, y el reloj hay que voltear a verlo.

### La jugada mínima: qué hizo el balón

Una jugada es **válida** con tres cosas, y nada más:

1. `play_type` — pase, acarreo, patada, despeje, gol de campo, punto extra…
2. **Al menos un participante con el balón**: `passer` + `receiver` en un pase
   completo, `rusher` en un acarreo, `kicker`, `returner`.
3. `yards_gained` — cero es un valor, no un hueco (un pase incompleto es cero).

Si la jugada anotó, además `points` y `scoring_team_id`. Eso es todo.

**Lo que NO entra en el mínimo, con su razón:**

| Campo | Por qué queda fuera |
|---|---|
| Taqueadores y asistencias | Es el campo que exige una segunda persona. La NCAA le pone un observador dedicado; las guías de preparatoria dicen que se agregue después |
| Reloj | Se captura **por serie**, no por jugada: de 120 capturas a 10–15 |
| Down y distancia | **Se derivan** (ver abajo) |
| Penalizaciones | Se agregan encima de la jugada que ya existe, cuando haya con quién |

Todo esto se agrega **sobre la misma fila** cuando la liga pueda. No hay
migración entre un nivel y otro: una jugada simplemente tiene más
participantes.

### El down no se captura, se deriva

Dentro de una serie, si se sabe dónde empezó y cuántas yardas ganó cada jugada,
**se sabe en qué down va**: 1 y 10 desde la 25, ganó 4 → 2 y 6; ganó 6 → 1 y 10
otra vez. Es la regla 4 aplicada a la captura.

Lo que rompe la cadena son las penalizaciones y los cambios de posesión que no
se anotaron. Por eso la pantalla **muestra el down derivado y deja corregirlo**:
el visor no captura el down, lo desmiente cuando se desvía. Se captura la
posición al **inicio de la serie** y el resto sale solo.

Es la diferencia entre teclear cuatro campos por jugada y confirmar uno.

Tres cosas que se cerraron al construirlo, porque se van a volver a preguntar:

- **`yard_line` son las yardas que faltan para la zona de anotación rival**
  (0–100), no la numeración pintada en el campo. Se eligió así porque hace que
  "1 y gol" salga solo: lo que falta por ganar nunca puede ser más que lo que
  falta para anotar, y `min(10, yard_line)` es toda la regla.
- **Una corrección rearranca la cadena.** No solo arregla esa jugada: el visor
  vio el campo y este código no, así que a partir de ahí se deriva desde lo que
  él dijo. Es también cómo se sale de una cadena rota sin empezar otra serie.
- **El quinto down no se inventa.** Cuando la cadena se rompe, la jugada sale
  con el down en blanco y marcada `cadena_rota`. Poner un "5º y 3" sería un
  dato falso donde un hueco es la verdad, y el hueco es lo que hace que alguien
  corrija.

### La serie es la unidad que abarata todo

`match_plays` gana `drive_number`. No es un capricho de modelo: es lo que hace
posible todo lo de arriba, porque los tres campos caros son **por serie y no
por jugada**:

- quién tiene el balón,
- el reloj,
- la posición de arranque.

Los tres se capturan una vez por serie —diez o quince veces por partido— y se
quedan en la primera jugada de esa serie; en las demás van en nulo. No hace
falta una tabla de series: una serie **es** un grupo de jugadas con el mismo
`drive_number`, y se resuelve al leer.

### Tres niveles, una sola bitácora

El visor elige al empezar qué va a capturar, y **la sesión lo declara**:

| Nivel | Qué captura | Cuánto cuesta | Qué produce |
|---|---|---|---|
| `scoring` | Solo las jugadas que anotaron | ~8 capturas · cualquiera | **Quién anotó**. No produce box score |
| `offense` | Todas las jugadas, mitad ofensiva | ~120 capturas · una persona que sabe de futbol | Box score de ataque completo |
| `full` | Lo anterior más taqueos y capturas | ~120 capturas · dos personas | Box score completo |

Los tres **escriben las mismas filas**. Una liga que arranca en `scoring` y en
dos temporadas llega a `full` no migra nada: sus jugadas viejas se quedan como
están y las nuevas traen más participantes. Eso es lo que compra la tabla
`play_participants`, y es la razón de que exista.

> **El nivel no es una preferencia, es un dato del que depende cómo se lee ese
> partido.** Si un partido capturado en `scoring` alimentara el box score
> derivado, ese box score diría que el equipo entero corrió 80 yardas en el
> partido —las de los touchdowns— y nada más. Sería un número **falso y con
> cara de verdadero**, que es la peor clase. Por eso el nivel se declara al
> empezar y viaja con la sesión.

### Dos formas de capturar, una sola forma de leer

Capturar jugada por jugada **no puede ser obligatorio**. Una liga chica, o un
visor que ese día no alcanzó, tienen que poder subir nada más los totales. Pero
si el mismo número se puede escribir en dos lugares, hay dos verdades — y eso
es lo que este proyecto no hace.

La salida es la que la regla 4 ya usa para la fase de un partido (`phase_id` o
`week_label`): **el dato se resuelve al leer, en cascada, y hay un solo ganador
por partido.**

1. ¿Ese partido tiene una sesión buena (`is_authoritative`) con nivel
   `offense` o `full`? El box score **se deriva de sus jugadas**.
2. ¿No la tiene —porque no se capturó, o porque se capturó en nivel
   `scoring`—? Se lee `player_match_stats`, la tabla de 16 contadores que ya
   existe, que pasa a ser la **captura por totales**.

El nivel `scoring` es el caso que obliga a que el paso 1 pregunte por el nivel
y no solo por "¿hay jugadas?": un partido con ocho jugadas de anotación **sí**
tiene jugadas, y derivar de ahí daría un box score falso con cara de
verdadero. Sus jugadas sirven para "quién anotó" y para nada más.

Nunca se mezclan, nunca se suman entre sí, y nadie copia lo derivado dentro de
la otra tabla. Un partido capturado por jugada y otro capturado por totales
conviven en la misma temporada sin que la liga tenga que saberlo: la tabla de
líderes los lee igual.

**Corregir una acreditación derivada** —la liga revisa el video y el
touchdown era del otro— se hace corrigiendo **la jugada**, no el total. Si
alguna vez hace falta forzar un total contra lo que dicen las jugadas, va en
una columna `*_override` **nueva**, nunca sobrescribiendo: regla 4, y el dato
viejo es el respaldo.

**El marcador del partido no cambia de dueño en esta versión.**
`matches.home_score` / `away_score` se siguen capturando a mano con el permiso
`marcadores`, que ya funciona. La suma de `points` de las jugadas es una
**segunda lectura** que el panel puede contrastar para avisar "esto no cuadra",
no un reemplazo. Cambiar de dónde sale el marcador publicado es otro cambio,
con su propia ventana de riesgo, y no tiene por qué viajar con este.

### Quién captura y quién ve

Un permiso nuevo, `estadisticas`, con el mismo reparto que `asistencia`:
`owner`, `admin` y `editor` (visor) de la liga lo traen; el tesorero no. El
equipo no captura, y lee lo suyo por `ver`. Vale igual lo de la sección
anterior: el dueño de la liga ya lo trae, así que el emprendedor que captura él
mismo no necesita otra cuenta ni cambiarse de rol.

El box score **sí es público** —a diferencia de la asistencia—: es el resultado
deportivo, que es justo lo que un torneo publica. Lo que no sale nunca es de
quién es cada dato personal detrás del jugador, que ya está cubierto por la
regla 7.

### Las tres decisiones que quedaban, y cómo se cerraron

Ninguna sigue abierta. Se dejan escritas con su porqué, porque las tres se van
a volver a preguntar.

- ~~Capturar sin internet~~ — **resuelto el 2026-09-20, y es requisito**: ver
  "Capturar sin señal", que además cambió la identidad de una jugada.
- ~~Qué tan fina es la captura mínima~~ — **decidido el 2026-09-20**: ver
  "Qué tan fina es la jugada mínima", arriba.
- ~~Si `player_match_stats` se renombra a los nombres de SportsML~~ —
  **decidido el 2026-09-20: no se renombra.** Se queda como está.

  No compra nada que no se pueda hacer igual de bien el día que haga falta. Lo
  único que ese renombre habilitaría es exportar a un formato estándar, y eso
  se resuelve con una tabla de equivalencias de veinte líneas
  (`pass_yards` → `passes-yards-gross`) escrita **el día que alguien de verdad
  pida esa exportación**, que hoy no ha pasado.

  Lo que sí cuesta es real: son 20 referencias en tres archivos
  (`config/schema/`, `routes/players.js`, `MatchStatsModal.jsx`), es un valor
  guardado, así que va con migración, y por la regla 6 se mueve en los tres
  lados o en ninguno — con la misma ventana de incompatibilidad al desplegar
  que tiene anotada el renombre de `/api/player-billing`.

  Y hay una razón de fondo para no preocuparse: **los nombres de SportsML
  importan en la salida derivada, no en las columnas**. El box score que sale
  de las jugadas se calcula al leer, así que se puede nombrar como se quiera,
  cuando se quiera, sin tocar una sola fila. Ahí es donde se usa el
  vocabulario, y ahí es gratis.

  **Y así quedó.** La tabla de equivalencias de veinte líneas está escrita
  (`EQUIVALENCIAS_SPORTSML`, en `utils/plays.js`) y es lo que las **dos** ramas
  de la cascada usan para salir: el box score se lee igual venga de las jugadas
  o de los totales tecleados. Costó lo que se dijo que costaría, no tocó una
  sola columna y no hubo ventana de incompatibilidad al desplegar. El día que
  alguien pida la exportación a StatCrew, el mapeo ya existe.

### La pantalla, y por qué se ve así

`MatchStatsPage.jsx`, en `/partidos/:matchId/estadisticas`. Se diseñó para **un
pulgar y con el partido enfrente**, que es la única restricción que de verdad
manda aquí: son ciento veinte capturas seguidas, así que un toque de más por
jugada son dos minutos perdidos y la vista en el celular en vez de en el campo.

- **Se escoge por número, no por nombre.** Es lo que el visor tiene a la vista
  en la espalda del jugador, y una rejilla de números cabe entera en la
  pantalla mientras que una lista de nombres obliga a buscar. El nombre va en
  el `title` para quien quiera confirmarlo.
- **El down derivado va grande y arriba**, porque se lee de reojo entre jugada
  y jugada sin dejar de ver el campo. No se captura: se muestra.
- **El reloj, la posición y de quién es el balón se preguntan una vez por
  serie**, en una franja que solo aparece cuando la serie está vacía. Es la
  decisión que abarata todo lo demás.
- **La defensa vive detrás de un `<details>` y solo en nivel `full`.** Es el
  campo que exige una segunda persona buscando en el montón.
- **El botón de guardar dice QUÉ falta** cuando está deshabilitado, en vez de
  quedarse gris. Sin señal no hay a quién preguntarle, y un botón mudo en la
  cancha es una captura perdida.
- **Las jugadas que todavía no suben se marcan** en la bitácora. No es una
  advertencia —están a salvo en la cola— pero el visor tiene derecho a ver
  cuáles viven nada más en su teléfono.

**La regla del down vive en los dos lados**, y es a propósito:
`frontend/src/utils/plays.js` es una copia de la derivación del backend. No es
descuido ni pereza — la pantalla tiene que poder decir "2º y 6" en una cancha
sin internet, donde no hay a quién preguntarle, y no hay forma de compartir un
módulo entre los dos paquetes. Es el mismo trato que ya tienen `matchScope.js`
y las zonas horarias: en vez de fingir que se comparte, hay una prueba que las
**cruza** (`frontend/tests/unit/plays.test.mjs`) y falla si se separan. Lo que
NO se copió es la acreditación —que una captura es un acarreo, que se parte
entre dos taqueadores—: eso vive una sola vez, en el backend, porque el box
score se lee de allá.

### La cola: aquí las capturas se ACUMULAN, al revés que el pase de lista

Es la diferencia más importante de `offlineQueue.js` y la más fácil de romper.
Un pase de lista es el estado **completo** de un equipo: dos capturas de lo
mismo son la misma y gana la última. Dos capturas de jugadas **no son la misma
cosa** — son la jugada 7 y la jugada 8. Fusionarlas reemplazando convertiría un
partido entero en su última jugada, y **en silencio**.

Así que el pendiente de jugadas se une por `client_play_id`. Eso además hace
que corregir algo que todavía no sube sea nada más volver a capturarlo. Tres
tipos conviven en la misma cola:

| Tipo | Llave | Qué hace |
|---|---|---|
| `plays` | por partido | El lote. **Acumula** |
| `play-edit` | por jugada | Corrige una que YA subió. Gana la última |
| `play-delete` | por jugada | Borra una que YA subió |

Corregir o borrar algo que **todavía está en el lote** no encola nada: se
edita o se saca del lote, porque del otro lado nunca existió. Sacarla necesitó
un `reemplazar()` aparte de `encolar()` — con la fusión, un lote recortado se
volvería a unir con el anterior y la jugada regresaría sin que nada fallara.

### Endpoints — `routes/plays.js` (`/api/plays`)

| Método | Ruta | Quién |
|---|---|---|
| `GET` | `/matches/:matchId/box-score` | **Cualquiera, sin cuenta** |
| `GET` | `/matches/:matchId/capture` | `estadisticas` |
| `POST` | `/matches/:matchId/sessions` | `estadisticas` |
| `PUT` | `/matches/:matchId/sessions/:sessionId/authoritative` | `estadisticas` |
| `POST` | `/matches/:matchId/plays` | `estadisticas` |
| `PUT` · `DELETE` | `/matches/:matchId/plays/:clientPlayId` | `estadisticas` |

Cuatro cosas que se decidieron escribiéndolos:

- **El lote hace `ON CONFLICT DO NOTHING`, no `DO UPDATE`**, y la diferencia
  importa más de lo que parece. Reenviar tiene que ser gratis, pero *pisar* no:
  una jugada que la liga ya corrigió —revisó el video y el touchdown era del
  otro— no puede volver a quedar como estaba porque el teléfono del visor
  recuperó la señal tres horas tarde. Corregir tiene su propio endpoint.
- **Un lote es todo o nada.** Una jugada mal armada rompe la petición entera en
  vez de guardar las buenas: media captura subida es peor que ninguna, porque
  nadie sabe cuál mitad falta. El duplicado es la única excepción —el mismo
  `client_play_id` dos veces gana el último—, porque eso lo produce la cola de
  verdad y ya sabemos resolverlo.
- **Un lote sin sesión no se rechaza: se le abre una.** Es la contraparte de
  "un partido, un capturista": quien capturó sin haber reclamado sube igual, en
  su propia sesión, que nace **no autoritativa** si ya había otra. Nunca se
  descarta lo capturado, y quién tenía razón lo decide una persona.
- **El panel devuelve las jugadas de TODAS las sesiones**, no solo de la buena.
  Es lo que permite que alguien compare las dos y elija; enseñar solo la
  ganadora haría invisible el dato que sigue existiendo.

### Antes de darlo por hecho

El backend se corrió de punta a punta contra una rama de Neon el 2026-09-20
(`backend/tests/plays.e2e.mjs`, 68 comprobaciones en verde). Lo que esa suite
cubre y una prueba unitaria no podía:

- ✅ **Reenviar el mismo lote es gratis**: seis jugadas subidas dos veces dejan
  seis filas y once participantes, no doce y veintidós. Es la promesa entera
  del modo sin señal y vive en un `ON CONFLICT` de Postgres.
- ✅ **La cascada entrega un solo box score**, y las dos ramas salen con las
  mismas llaves. Un partido en `scoring` **no** deriva, aunque tenga jugadas.
- ✅ **Tomar el control no borra nada**: las jugadas del primer capturista
  siguen ahí y el panel muestra las dos sesiones.
- ✅ **Las reglas de la NCAA sobreviven el viaje por la base**, no solo dentro
  de la función pura: tres intentos de pase y no cuatro, la captura como
  acarreo de −8, y media captura para cada taqueador.

Y con el **modo avión prendido**, contra la compilación real (`vite preview`,
no el servidor de desarrollo — es la única forma de probar el cache-first
sobre `/assets/`):

- ✅ Preparar el partido con señal, apagarla, capturar dos jugadas, **recargar
  la página**, capturar más, volver a encender y comprobar que subió todo **una
  sola vez**. En la base: 0 duplicadas y 0 participantes huérfanos.
- ✅ El down se derivó **sin señal**: 1º y 10 desde la 60, ganó 5 → 2º y 5,
  ganó 3 → 3º y 2. Es la copia del frontend haciendo exactamente su trabajo.
- ✅ Recargar sin señal **no devolvió la pantalla al estado preparado**: las dos
  jugadas de la cola siguieron ahí y siguieron marcadas como pendientes. Era el
  bug número 3 del pase de lista y aquí no se repitió, porque la unión con la
  cola se puso desde el principio.
- ✅ El aviso del navegador al salir con capturas pendientes se disparó.

### Tres bugs, y dónde apareció cada uno

**1. El `PUT` de corrección dejaba la jugada sin participantes** — lo encontró
la suite de punta a punta. Borraba sus participantes y los volvía a insertar
**en la misma sentencia**; los CTE de Postgres comparten un snapshot, así que
el `INSERT` veía las filas viejas todavía presentes, su `ON CONFLICT` no
insertaba nada, y después el `DELETE` se las llevaba. No fallaba, no avisaba y
el 200 se veía igual de bien. Ahora los dos CTE que escriben tocan la misma
tabla pero nunca la misma fila —el `DELETE` se queda con quien ya no viene, el
`INSERT` con quien sí—, que es exactamente el patrón que el `PUT` del pase de
lista ya tenía escrito y que aquí no se había seguido.

**2. `Number(null)` es 0, y aquí eso miente** — lo encontró capturar una
jugada de verdad en el navegador. El down, la distancia y la yarda son
opcionales y llegan vacíos casi siempre. Pasarlos por `Number()` sin filtrar
convertía "no se capturó" en **yarda 0** —la línea de gol— y en "0 por ganar",
así que la pantalla anunciaba **"1º y gol" con la jugada capturada en media
cancha**. Es la misma familia que el `yards_gained NOT NULL` de arriba: un
hueco que se vuelve un número con cara de verdadero. Ahora un campo opcional
vacío se queda vacío, y un cero que alguien **sí** capturó se respeta — la
yarda 0 existe y "4º y 0" también.

**3. "Down desconocido — algo no se capturó" en una serie recién abierta** —
también del navegador. No saber el down todavía y haberlo perdido son cosas
distintas: una serie vacía no sabe nada porque nadie ha capturado nada, y eso
es normal. Gritarle una falsa alarma en amarillo al visor que acaba de abrir la
pantalla es exactamente el momento en que menos sirve. Ahora la serie vacía
dice "Empieza la serie" y el aviso se guarda para cuando la cadena de verdad se
rompe, que es cuando sí pide que alguien corrija.

**Lo que NO está verificado**, dicho de frente:

- **Un teléfono de verdad.** Se probó con Chromium y el modo offline de
  Playwright, que apaga la red pero no mata la pestaña, no se queda sin batería
  y no tiene al administrador de memoria de Android decidiendo cerrar la app a
  media captura. Es la misma limitación que ya tenía el pase de lista.
- **Un partido completo capturado por una persona.** Ciento veinte jugadas
  seguidas, con el partido enfrente y sin poder pedir repetición, es donde se
  va a ver si la jugada mínima es de verdad mínima. Ningún endpoint ni ninguna
  pantalla abierta en el escritorio contesta eso: lo contesta un visor en una
  cancha, y todavía no ha pasado.

## Capturar sin señal

**Decidido y construido el 2026-09-20.** Es requisito, no mejora. Muchas
canchas no tienen señal, y una captura que exige conexión por jugada
sencillamente no se usa: se vuelve al papel en el segundo partido. Gobierna las
dos pantallas del visor —el pase de lista y la captura por jugada— así que se
diseña una vez y sirve para las dos.

**La capa está construida y tiene sus dos consumidores**: el pase de lista y la
captura por jugada. Los tres apartados que colgaban de la segunda —la llave de
una jugada, el orden por `sequence` y la sesión de captura— también están
construidos y verificados. La verificación está en `docs/CHANGELOG.md`.

Que la segunda pantalla entrara poniendo **tres despachadores y nada más** es
la prueba de que la capa quedó en el lugar correcto: la persistencia, el
backoff, el contador y el aviso al salir ya funcionaban. Lo único que sí hubo
que cambiar fue la regla de fusión, porque las jugadas se **acumulan** donde el
pase de lista se reemplaza — el porqué está en "Estadísticas por jugada".

### Lo que había, y lo que se construyó

Lo que había el 2026-09-20 por la mañana, y por qué no alcanzaba:

- `public/sw.js` existía **pero solo hacía push**: sin manejador `fetch`, sin
  cachear nada.
- Se registraba dentro de `SubscribeButton.jsx`, o sea **solo si alguien se
  suscribió a las notificaciones**. Un visor que nunca tocó ese botón no tenía
  service worker, y por lo tanto no tenía nada sin señal.
- No había `manifest.json`: la app no se instalaba en el teléfono.
- El token dura **7 días** (`middleware/auth.js`), así que una jornada completa
  sin señal no lo tumba. Eso ya estaba resuelto.

Lo que ahora corre:

| Pieza | Dónde |
|---|---|
| El service worker cachea la app y **se registra al arrancar** | `public/sw.js` · `utils/serviceWorker.js` |
| La capa local en **IndexedDB**: el partido preparado y la cola | `utils/offlineDb.js` |
| La **regla** de la cola: qué se fusiona, cuándo se reintenta | `utils/offlineQueue.js` (pura, la cubre el CI) |
| La cola viva: reintenta sola, sobrevive a recargar y sube al volver la señal | `utils/offlineOutbox.js` |
| `manifest.webmanifest`, para instalarla | `public/` |

**El service worker nunca cachea `/api/`**, y eso es una decisión y no un olvido:
una respuesta de API servida desde el cache HTTP se ve idéntica a una recién
traída. Los datos van a IndexedDB, donde la pantalla sabe **de cuándo son** y lo
dice — que es la diferencia entre pasar lista contra un roster de hace tres
semanas sin enterarse, y saber que eso es lo que estás haciendo.

**El `PUT` idempotente ya estaba**: nació así con el pase de lista, porque recibe
la lista completa. Subir el mismo lote dos veces deja exactamente el mismo
estado, así que la cola puede reintentar sin pensarlo.

### Se prepara con señal, se captura sin ella

Una descarga **explícita y previa**, no un cache oportunista. El visor abre el
partido con señal —en su casa, en el estacionamiento— y presiona **Preparar
partido**: eso baja el partido, los dos rosters vigentes a esa fecha y la
pantalla misma.

> **Por qué explícita.** El cache oportunista —"se guarda lo que hayas
> visitado"— falla exactamente cuando importa: el visor que nunca abrió esa
> pantalla con señal llega a la cancha sin nada, y ahí ya no hay forma de
> avisarle. Una descarga que se pide se puede verificar **antes** de salir, y
> la pantalla puede decir "listo, este partido ya se captura sin señal". La
> diferencia entre las dos es quién se entera del problema y cuándo.

### La llave de una jugada la pone el cliente — construido

`UNIQUE(match_id, sequence)`, como estaba escrito en "Estadísticas por jugada",
**no sobrevive al modo sin señal**: `sequence` la asigna el dispositivo, y dos
dispositivos empiezan los dos en 1. La identidad se mueve a una llave que nace
en el celular, junto con la jugada:

| Campo | Qué es |
|---|---|
| `client_play_id` | Un UUID (`crypto.randomUUID()`) generado al capturar la jugada, offline |
| `UNIQUE(match_id, client_play_id)` | La identidad real. El envío hace `ON CONFLICT DO NOTHING` |
| `sequence` | Se queda, pero como **orden de captura**, ya no como identidad |

**Este proyecto ya usa ese patrón**: `auto_cycle_key` en la mensualidad del
club, que hace que generar el mismo ciclo dos veces no cobre dos veces. Aquí
compra lo mismo: subir el mismo lote dos veces es gratis, que es justo lo que
pasa cuando el internet del campo va y viene.

### El orden sale de `sequence`, nunca de `created_at` — construido

El `created_at` de una jugada capturada sin señal es **el momento en que se
subió**, no el momento en que pasó: un partido entero puede llegar con el mismo
segundo. El orden sale de `sequence` dentro de su sesión de captura.

Queda escrito porque ordenar por fecha es lo primero que alguien va a intentar,
el resultado se ve razonable en un partido capturado en vivo, y el partido
capturado sin señal sale revuelto sin que nada falle.

### Un partido, un capturista a la vez — construido

Una **sesión de captura** —`match_capture_sessions`, la tabla que también
carga el nivel— reclama el partido. Un segundo dispositivo ve "Fulano está
capturando este partido desde las 10:32 — ¿tomar el control?", y tomarlo es
explícito y queda registrado con quién y cuándo.

Sin eso, dos visores capturando el mismo partido producen dos medias listas que
**nadie puede volver a unir**: no hay forma automática de saber si dos jugadas
parecidas son la misma capturada dos veces o dos jugadas distintas.

Y la contraparte, que importa más: **nunca se descarta lo capturado**. Si
alguien capturó sin haber reclamado el partido, sus jugadas suben igual, en su
propia sesión, y el panel muestra las dos para que **una persona** elija cuál
es la buena — que es lo único que hace `is_authoritative`. La
plataforma no adivina cuál era la buena — es la regla 10 otra vez, y la misma
idea de la regla 4 de que un dato mal capturado se corrige y no se borra.

### El riesgo que no se puede tapar

Mientras las jugadas viven solo en el celular del visor, viven **en un solo
lugar**: si borra los datos del navegador o pierde el teléfono, se perdieron.
Es el mismo riesgo que tiene la hoja de papel que esto sustituye —no uno
nuevo— pero la pantalla tiene que decirlo en voz alta en vez de dejarlo
implícito:

- un contador visible de **"47 jugadas sin subir"**, siempre a la vista;
- un aviso al intentar salir con jugadas pendientes;
- y el envío en cuanto vuelva la señal, sin que nadie tenga que acordarse.

Lo que convierte esto en una pérdida no es que el dato viva en el teléfono, es
que nadie se entere de que todavía vive ahí.

### Lo que se construyó, en orden — y lo que queda

1. ✅ **El service worker cachea la aplicación y se registra al arrancar**, no
   dentro del botón de notificaciones.
2. ✅ **La capa local en IndexedDB**: el partido preparado, los rosters y la
   cola de lo capturado. No fue dependencia nueva — es API del navegador.
   `localStorage` no servía: es chico, es síncrono y ya carga el token.
3. ✅ **La cola de envío**, que reintenta sola y sobrevive a recargar la página
   y a volver a entrar.
4. ✅ **Los dos endpoints idempotentes**: el `PUT` de asistencia ya nacía
   idempotente porque recibe la lista completa. El lote de jugadas con
   `client_play_id` se construyó el 2026-09-20 y la suite comprueba que
   reenviarlo no duplique nada.
5. ✅ **`manifest.webmanifest`** para que se pueda instalar.

### Tres cosas que solo se vieron corriéndolo

Las tres se encontraron con el modo avión prendido, ninguna leyendo el código, y
las tres dejaban la pantalla inservible justo en la cancha. Quedan escritas
porque la captura por jugada va a pasar por el mismo camino:

1. **`Vary` hacía que el cache no encontrara lo que él mismo guardó.** Vite emite
   sus scripts con `crossorigin`, el navegador los pide con cabecera `Origin` y
   el servidor contesta `Vary: Origin`. El service worker los había guardado sin
   `Origin` (desde `cache.add`), y `caches.match` respeta `Vary`: la navegación
   salía del cache, el JavaScript no, y la app abría **en blanco**. Se busca con
   `{ ignoreVary: true }`, que aquí no pierde nada — son archivos del mismo
   origen y con hash en el nombre.
2. **Los chunks de `lazy()` no están en el DOM.** La lista de lo que hay que
   guardar se sacaba de `script[src]`, que ve el script principal pero **no** lo
   que se cargó con `import()` — y cada página de esta app es justo eso
   (`App.jsx` las carga con `lazy()`). El visor preparaba el partido, llegaba a
   la cancha, y ahí la app arrancaba y se moría pidiendo un chunk que nadie
   guardó. Ahora la lista sale de `performance.getEntriesByType('resource')`,
   que sí lista todo lo que de verdad se descargó.
3. **Recargar sin señal devolvía la pantalla al estado preparado.** La captura
   seguía a salvo en la cola —no se perdía nada— pero el visor la veía
   desaparecer y volvía a marcar sobre una base vieja. Lo que está en la cola
   manda sobre lo que trajo el servidor, hasta que suba.

### Y un bug viejo que solo ahora tenía consecuencias

**Quedarse sin señal cerraba la sesión.** `AuthContext` borraba el token ante
**cualquier** fallo de `/auth/me`, incluido "no llegué al servidor". El visor
abría la app en una cancha sin internet y la app lo sacaba — justo donde más
falta le hacía estar dentro.

Ahora `api/client.js` marca el error (`err.offline`) para distinguir "el
servidor dijo que no" de "no llegué al servidor", y la sesión solo se cierra con
lo primero. La última respuesta de `/auth/me` se guarda para poder abrir sin
señal sabiendo quién eres; el token dura 7 días, así que una jornada entera no
lo tumba.

### Antes de darlo por hecho

Esto no se puede verificar leyendo el código ni con una prueba unitaria, y es
justo la clase de cosa que se rompe en la cancha y no en el escritorio:

- ✅ **Con el modo avión prendido, de punta a punta**: preparar el partido con
  señal, apagarla, pasar lista, **recargar la página**, marcar más, volver a
  encender la señal y comprobar que subió todo, una sola vez. Corrido el
  2026-09-20 contra la compilación real (`vite preview`, no el servidor de
  desarrollo — es la única forma de probar el cache-first sobre `/assets/`,
  porque en `dev` esos archivos no existen). Ahí salieron las tres cosas de
  arriba.
- ✅ **El mismo lote enviado dos veces**: el `PUT` del pase de lista se probó
  reenviando la misma lista y deja el mismo estado, sin filas de más.
- ✅ **Dos dispositivos sobre el mismo partido**: cubierto por `plays.e2e.mjs`
  el 2026-09-20 — el segundo capturista recibe 409, tomar el control queda
  registrado y las jugadas del primero siguen ahí. Para el pase de lista no
  aplica: el `PUT` manda la lista completa y gana el último, que es el
  comportamiento que se quiere ahí.

**Lo que este montaje NO prueba**, dicho de frente: un teléfono de verdad. Se
probó con Chromium y el modo offline de Playwright, que apaga la red pero no
mata la pestaña, no se queda sin batería y no tiene el administrador de memoria
de Android decidiendo cerrar la app a media captura. Eso es exactamente lo que
`manifest.webmanifest` existe para mitigar, y no está verificado en hardware.

## La ficha de un equipo

Lo que el equipo (o su liga) llena en "Editar equipo" (`TeamForm.jsx`) y lo que
enseña su ficha pública (`TeamInfoPanel.jsx`): portada, logo, nombre, contacto,
redes y links predeterminados. Todo lo de la ficha es público; el color del
club no, solo pinta su panel de trabajo.

Los links predeterminados —transmisión y boletos, en casa y de visita— salen solos
en la página de cada partido del equipo, junto a los que ponga la liga, y se leen
de aquí cada vez: cambiarlos los cambia en todos sus partidos y no toca los de la
liga (ver "Cómo verlo: los links de la liga y los de cada equipo").

### Guardar es todo o nada (2026-12-06, PD-15)

"Guardar cambios" (`PUT /manage/teams/:id`) son hasta tres escrituras: la fila del
equipo, su color —aparte, porque es el único campo que se puede vaciar— y su
organización (país y descripción). Hasta el 2026-12-06 iban sueltas, y el color se
revisaba **después** de guardar lo demás: un color tecleado como "verde" en el campo
junto al selector contestaba 400 con el nombre, la ciudad y los links ya guardados,
y quien veía el error creía que no se había guardado nada. Es el mismo modo de falla
que confundió en el bug del país vacío (ver el CHANGELOG). Ahora:

- **Lo que se valida, se valida antes de escribir.** El color se revisa con todo lo
  demás, antes de la primera escritura. Eso arregla el caso conocido.
- **Las tres escrituras van en una transacción de verdad**, `db.transaction`: si
  cualquiera falla, las otras se deshacen. Eso cubre las que todavía no se conocen.

`db.transaction(async (tx) => …)` nació aquí y sirve para cualquier ruta. Hasta
entonces lo atómico tenía que ser una sola sentencia con CTEs, porque `db.prepare`
toma del pool la conexión que esté libre y dos escrituras seguidas pueden ir por
conexiones distintas: un `BEGIN` mandado por una no protege a la otra. La
transacción saca **un** cliente del pool y manda todo por él, de `BEGIN` a
`COMMIT`, y el pooler de Neon (PgBouncer en modo transacción) le deja la misma
conexión del servidor mientras dura; es lo que `initSchema()` hace en cada arranque
desde septiembre (ver "El candado de migración: de sesión a transacción"). Se
comprobó a través del pooler de `desarrollo-local`, sin escribir ninguna fila:
dentro de la transacción todas las consultas tienen el mismo número de transacción
y ven la misma tabla temporal, Postgres la da por guardada al terminar y por
deshecha si el callback lanza o si una consulta falla, y el pool sigue sano después.

Tres reglas para usarla, también escritas junto al código (`config/consultas.js`):

- **Adentro, solo `tx.prepare`.** Un `db.prepare` dentro del callback va por otra
  conexión: no se deshace con la transacción, y si toca una fila que ella ya
  bloqueó, se queda esperando a una transacción que lo espera a él.
- **Adentro, solo la base**: ni un fetch ni subir una imagen. La conexión queda
  apartada del pool mientras dura, y son 10.
- **Una consulta que llega después del `COMMIT`** (un `await` olvidado) falla con
  su propio error en vez de colarse en esa conexión, que para entonces ya puede
  estar atendiendo a otra petición.

Una sola sentencia con CTEs sigue siendo lo indicado cuando cabe: es un viaje en
vez de varios y no aparta ninguna conexión. La transacción es para cuando no cabe,
como aquí, donde dos de las tres escrituras dependen de qué trae la petición.

### Ciudad, institución y mapa, en vez de "Ubicación" (2026-10-30)

Lo pidió Alfredo: el campo libre "Ubicación" se cambió por tres —**Ciudad**,
**Institución** y **Link de Google Maps**—, las tres opcionales. Son columnas
nuevas de `teams` (`city`, `institution`, `maps_url`), con los nombres que ya
usan las sedes para lo mismo (`venues.city`, `venues.institution`).

- **Columnas nuevas, no `location` con otra etiqueta.** Al censarla, 37 de los
  63 equipos que la habían llenado tenían su universidad ("UNIVERSIDAD AUTÓNOMA
  DE NUEVO LEÓN", "ITESM CAMPUS MONTERREY") o un estado ("ARIZONA"), no una
  ciudad. Cambiarle solo el nombre habría puesto esas universidades dentro de
  "Ciudad". Alfredo decidió que Ciudad e Institución arranquen vacías y que cada
  equipo las llene al editar.
- **`location` se queda como respaldo** (regla 4): ya nadie la escribe ni la
  muestra, pero lo que tenía sigue en la base. Mientras un equipo no llene
  ciudad ni institución, su ficha ya no enseña ese dato.
- **El link de Maps se valida igual que el de una sede**
  (`isValidGoogleMapsUrl` en el backend, `validGoogleMapsUrl` en el
  formulario): solo `google.com/maps…`, `maps.app.goo.gl` y `goo.gl/maps`. La
  ficha lo enseña como "Ver en Google Maps" con un enlace, así que no puede
  servir para mandar a la afición a cualquier sitio.
- **El link no se pasa a mayúsculas**, a diferencia de ciudad e institución: el
  corto del botón "Compartir" (`maps.app.goo.gl/…`) distingue mayúsculas y
  dejaría de abrir.

## Equipos independientes (sin liga)

Hasta ahora un equipo solo podía existir colgado de una liga (`teams.league_id
NOT NULL`, lo creaba la liga desde su panel o lo reclamaba un representante por
invitación). Ahora un equipo se puede registrar directo, sin pertenecer a
ninguna liga de la plataforma — mismo mecanismo de verificación que cualquier
otra organización, y sin que le falte ninguna función por no tener liga.

### Modelo

- `teams.league_id` es ahora **opcional** (`config/schema/05-billing.js`, `ALTER TABLE teams
  ALTER COLUMN league_id DROP NOT NULL`). Un equipo de liga no cambia en nada;
  solo un equipo nuevo sin liga nace con `league_id = NULL`.
- Al registrarse, se crea de una vez su fila en `organizations` (`type =
  'team'`) y su membresía en `organization_members` (`role = 'owner'`) — antes
  esto solo pasaba para equipos de liga, y hasta el próximo arranque del
  servidor (el backfill de `initSchema`). País y descripción viven en esa
  organización, no en `teams` (misma idea que "organizations es la capa de
  identidad común" ya documentada en `config/schema/01-base.js`).
- `teams.show_on_platform` (booleano, nace en `FALSE`): si el equipo aparece en
  la sección "Equipos" del home. Es **autoservicio, sin aprobación de nadie**
  — distinto al mecanismo de `leagues.is_public`/`publish_requested`, que sí
  pasa por un admin. A uno que ya es miembro del roster de una liga pública este
  campo no le afecta: sale por ella (`GET /leagues/all-teams`,
  `routes/leagues.js`). A uno que juega en una liga sin publicar sí, desde el
  2026-12-29 (ver "Entrar a una liga sin publicar no lo saca del home").

Uno independiente entra a una liga cuando ella lo invita y él acepta (ver "Un
equipo vive en varias ligas"). Sigue siendo suyo: la liga no edita su perfil ni ve
su padrón, y si algún día sale de ella vuelve a ser independiente, con todo lo
suyo.

### Endpoints nuevos/cambiados

| Método | Ruta | Qué hace |
|-|-|-|
| `POST` | `/manage/teams` | Registra un equipo sin liga — crea `teams` + `organizations` + `organization_members` de un jalón. Owner = quien lo registra, de inmediato (a diferencia de un equipo de liga, que nace sin representante hasta que alguien reclama una invitación). |
| `PUT` | `/manage/teams/:id` | Ahora también acepta `country_id`/`description` (se guardan en la organización del equipo) y `show_on_platform`. |
| `GET` | `/admin/organizations` | Ya incluye a los equipos **independientes** (antes excluía `type = 'team'` por completo) — verificables con el mismo botón `is_verified` que medio/tienda/clínica/marca. Desde el 2026-10-29 es el único botón que tienen ahí: no se publican desde esa pestaña (ver "Organizaciones: publicar y verificar"). Un equipo de liga aparece aquí desde que se entrega; antes lo administra su liga desde su panel. |
| `GET` | `/leagues/all-teams` | Suma, además del roster de ligas públicas, a los equipos con `show_on_platform = TRUE`: hasta el 2026-12-29, solo a los independientes. |
| `GET` | `/billing/teams/:id/statement` | Un equipo sin liga no tiene relación de cobranza con nadie — regresa un estado de cuenta vacío en vez de tronar. |

### Frontend

- `pages/RegisterTeamPage.jsx` — `/registrar-equipo`, enlazado desde
  "Registrar Organización" y desde la barra de logos del panel
  (`OrgLogoBar.jsx`). Reusa `TeamForm.jsx` en modo `independent` (nuevo prop):
  ahí, y solo ahí, se muestran país/descripción y el interruptor de aparecer
  en el home — un equipo de liga no ve estos campos.
- `components/TeamProfileSection.jsx` — el botón "Mostrar en el home" y "Ocultar
  del home" vive en el perfil del equipo, también para uno que juega en una liga
  sin publicar.
- `pages/Dashboard.jsx` (`TeamOnlyPanel`) — para un equipo sin liga, muestra
  el badge "✓ Verificado" (si aplica) en vez del nombre de la liga, el mismo
  patrón de banner que ya usan las ligas para pedir aparecer en público
  (aquí es un solo botón, sin solicitud/aprobación), y ya no pide su estado
  de cuenta (no aplica sin liga).

### Bugs corregidos por volver `league_id` opcional

Necesarios para que un equipo sin liga no rompiera nada que asumía que
siempre había una:

- `middleware/ownership.js` (`teamOwnerRequired`, `teamLeagueOwnerRequired`):
  buscaban la liga del equipo sin validar que existiera — con `league_id`
  NULL, `league.organization_id` tronaba. Ahora, sin liga, la máxima
  autoridad sobre el equipo es su propio dueño (o un admin).
- `routes/auth.js` (`GET /auth/me`): el `JOIN` con `leagues` era `INNER JOIN`
  — un equipo sin liga simplemente desaparecía de "Mi panel" de su propio
  dueño. Ahora es `LEFT JOIN` (y trae `country_id`/`description`/`is_verified`
  desde su organización).

### Pendiente / fuera de esta versión

- ~~El badge "✓ Verificado" solo se ve hoy en el panel del propio equipo, no en
  su ficha pública~~ — **ya no aplica**: `TeamStrip` muestra la palomita (con
  `title`/`aria-label` que le dan el significado, porque la franja es chica y
  va en cuadrícula) y `TeamInfoPanel` la pastilla completa "✓ Verificado".
- ~~No existe flujo de traspaso de dueño para un equipo independiente~~ —
  **resuelto a medias el 2026-09-20**. Con el modelo de roles construido hay
  **varios dueños a la vez**: quien registra el equipo puede invitar a un
  segundo dueño desde el principio (la invitación con rol `owner` pide el
  permiso `duenos`, que solo un dueño tiene), y perder una cuenta deja de ser
  fatal. ~~Lo que sigue sin existir es el **rescate**~~ — **resuelto el
  2026-11-26** (era `PD-13`): si el único dueño perdió acceso a su cuenta, el
  admin de la plataforma agrega su cuenta nueva como dueño desde Panel Admin →
  Usuarios → "Agregar a una organización". Ver "Sin link: el Panel Admin agrega
  a una cuenta que ya existe". Hasta ese día la salida eran dos pasos sin
  pantalla: invitarla y cederle el puesto con `transfer-owner`.

## Playbook del equipo

**Construido, verificado contra `desarrollo-local` y desplegado el
2026-10-08.** Se pidió como una primera versión simple que después se ajusta;
lo que se dejó fuera está al final de esta sección.

Una pestaña del panel del club, junto a Staff, donde el cuerpo técnico sube
imágenes de sus jugadas —fotos del pizarrón, capturas de un diagrama— y les
pone título. Tocar una la abre en pantalla completa, con flechas para pasar a
la de al lado.

### Quién lo ve, y por qué así

| Quién | Playbook |
|-|-|
| Dueño · Administrador · Coach del equipo | Lo ven, suben, ponen o cambian el título y **borran cualquier imagen**, aunque la haya subido otra persona |
| Tesorero · Editor de roster | No: ni la pestaña ni la API |
| La liga, con cualquier rol | **Nunca**, en ningún estado del equipo |

- **Un solo permiso, `playbook`, para ver y para editar.** El playbook lo arma
  el cuerpo técnico junto, no cada quien lo suyo: si solo quien subió una
  imagen pudiera borrarla, la jugada vieja de un coach que ya se fue se
  quedaría para siempre. Es el primer permiso que el coach tiene y el tesorero
  no; hasta aquí el coach solo podía mirar (ver "Los roles").
- **La liga no entra, y no por omisión.** La guarda, `teamPlaybookRequired`, no
  es `guardaDeEquipo`, que deja pasar a la liga que administra al equipo: las
  jugadas son lo más privado de un equipo frente a sus rivales, y la liga
  administra también a los rivales. Tiene la forma de la guarda del padrón sin
  su 409: antes de la entrega simplemente no hay nadie del equipo que lo abra.
  El administrador de la plataforma sí pasa, como en todas las guardas.
- **Borrar es de verdad.** Además de la fila se borra el archivo en Cloudinary
  (por su `public_id`, con `invalidate` para vaciar también la copia del CDN).
  Las URLs de Cloudinary no llevan firma —las abre quien tenga el link—, y una
  jugada que el equipo quitó no debe seguir viva en un link viejo. Si
  Cloudinary falla en ese paso, la imagen ya salió del playbook y el error
  queda en los logs.

### Modelo

`team_playbook_images`, una fila por imagen, colgada del equipo con `ON DELETE
CASCADE`: eliminar un equipo se lleva su playbook, como su padrón.

| Columna | Qué guarda |
|-|-|
| `image_url` | La URL en Cloudinary, carpeta `lifa-app/playbook` |
| `public_id` | La llave del archivo en Cloudinary. No viaja en la API: solo sirve para borrarlo |
| `title` | Opcional. **NULL cuando no hay**, nunca cadena vacía (`utils/playbook.js`) |
| `uploaded_by` | Quién la subió. `SET NULL` si se borra la cuenta: la jugada es del equipo |

Cada imagen se guarda hasta de 2000 px por lado y sin recorte —una jugada se
lee completa o no sirve—, y se aceptan hasta 8 MB por archivo, porque una foto
de pizarrón tomada con el celular pesa más que un logo. La cuadrícula no baja
esos 2000 px: le pide a Cloudinary una versión de 640 px por la URL
(`frontend/src/utils/imagenes.js`), que además le entrega a cada navegador un
formato que sabe pintar, una foto HEIC de iPhone incluida.

### Endpoints — `routes/playbook.js` (`/api/playbook`)

| Método | Ruta | Qué hace |
|-|-|-|
| `GET` | `/teams/:teamId` | Las imágenes, la más nueva primero, con el nombre de quien la subió |
| `POST` | `/teams/:teamId` | Sube una imagen (multipart: `file` y `title` opcional) y la guarda en el mismo viaje |
| `PATCH` | `/teams/:teamId/images/:imageId` | `{ title }`. Vacío lo quita; sin `title` es 400 |
| `DELETE` | `/teams/:teamId/images/:imageId` | Borra la fila y el archivo |

`team_id` va en el `WHERE` de cada `PATCH` y `DELETE`: el permiso se revisa
sobre el equipo de la URL, así que la imagen de otro equipo no se alcanza
cambiando solo el id (404). Y la guarda corre **antes** de leer el archivo: a
quien no puede se le contesta 403 sin que nada suyo llegue a Cloudinary.

### Frontend

`components/TeamPlaybookSection.jsx`, en `/panel/equipo/:id/playbook`. Se
pueden elegir varias imágenes a la vez: suben de una en una, cada una entra a
la cuadrícula en cuanto sube, y si una falla, "Reintentar" sigue desde esa sin
duplicar las anteriores. Con una sola se le pone título de una vez; con
varias, después, desde cada imagen.

Detrás de cada imagen va un fondo claro y no el negro del panel: un diagrama
exportado con fondo transparente trae líneas negras, y sobre negro no se
verían.

### Fuera de esta versión

- Carpetas o categorías (ofensiva, defensiva, equipos especiales) y un orden
  propio. Hoy es una sola lista, la más nueva primero.
- Que los jugadores vean el playbook. Hoy es del cuerpo técnico; abrirlo a
  jugadores pide decidir antes qué se comparte y con quién.
- Video, PDF y comentarios por jugada.
- Reducir la foto en el celular antes de subirla. Hoy viaja completa (hasta
  8 MB) y Cloudinary la recorta al guardarla.

## Organizaciones: publicar y verificar

**Decidido el 2026-10-29.** Medios, tiendas, clínicas y marcas se registran
solos (`POST /organizations`) y nacen privados y sin verificar. Hasta ese día un
solo botón de la pestaña Organizaciones del panel admin, "Marcar verificada",
hacía tres cosas a la vez: metía a la organización al directorio del home, le
ponía la insignia y, si era un medio, le daba permiso de transmitir partidos. No
había forma de mostrar una tienda sin certificar quién es, ni de certificar a un
medio sin mostrarlo.

Ahora son dos botones, el mismo modelo que las ligas, y los dos los toca
únicamente el admin de la plataforma:

| Botón | Columna | Qué dice | Qué hace |
|-|-|-|-|
| **Publicar / Ocultar** | `organizations.is_public` | Que la plataforma la muestra | Sale en el directorio del home ("Medios de comunicación", "Tiendas y proveedores") y su página abre para cualquiera |
| **Marcar verificada / Quitar verificación** | `organizations.is_verified` | Que se confirmó quién es | La palomita en el directorio y "✓ Verificada" en su página |

Un medio necesita **las dos** para transmitir (abajo).

### El medio abre su ficha; la tienda, su página

Tocar un medio en el home abre su ficha encima, como la de un equipo
(`OrganizationInfoPanel`, con la misma pastilla "✓ Verificada"); tocar una
tienda lleva a su página. En la ficha cabe todo lo de un medio —ya viene en `GET
/organizations`, abajo—, y no lo de una tienda: su catálogo y el botón de
WhatsApp. La misma ficha abre su logo en "También transmiten" de un partido
cuando no puso link para ese partido (ver "Transmisiones").

**La ficha sustituye a la vista pública de su página (2026-10-30).** Con el home
y el partido abriendo la ficha, a la vista pública de un medio ya no llegaba
nadie, y Alfredo pidió borrarla. `/panel/organizacion/:id` queda así:

| Tipo | Quien la administra | Cualquier otro (el "Ver" del panel admin, un link viejo) |
|-|-|-|
| Tienda | Su página, con "Administrar tienda", que lleva a su panel (ver "El panel de una tienda") | Su página: catálogo y WhatsApp |
| Medio | Su panel (ver "El panel de un medio"); "Ver como público", en Perfil, abre la ficha encima | La ficha; cerrarla lleva al home |
| Clínica, marca | Directo al formulario; "Ver como público" abre la ficha encima | La ficha; cerrarla lleva al home |

Clínica y marca van con el medio: no salen en el home, así que su página
tampoco tenía otra entrada, y la ficha enseña lo mismo que enseñaba esa vista.
"Ver como público" enseña lo ya guardado, no lo que está a medio escribir en el
formulario.

### Lo que enseña su ficha

**Desde el 2026-10-30**, además de logo, nombre, palomita, país, descripción y
sitio web, una organización puede poner **foto de portada, Facebook, Instagram,
YouTube, TikTok, correo y número de contacto**. Lo pidió Alfredo para los
medios: un medio vive de que lo sigan en sus redes, y la ficha era un callejón
sin salida con un solo botón. Son columnas de `organizations` con los mismos
nombres que en `teams` y `leagues` (`cover_url`, `facebook_url`,
`instagram_url`, `youtube_url`, `tiktok_url`, `contact_email`,
`contact_phone`). YouTube llegó el mismo día en una migración aparte, porque la
primera tanda ya estaba en `main`.

- **Valen para los cuatro tipos**, no solo para el medio: tienda, clínica y
  marca comparten página y formulario, y a una tienda le sirve igual que la
  encuentren por Instagram. Liga y equipo guardan los suyos en `leagues` y
  `teams`; en su fila de `organizations` estas columnas quedan en NULL y no se
  leen.
- **Todo es público, y el formulario lo dice** ("Todo lo de esta sección lo ve
  cualquiera que abra tu organización"). Quien pone un teléfono tiene que
  saber que no es un dato interno: la ficha lo enseña como enlace `tel:`.
- **Una sola lista** (`CAMPOS_DE_FICHA`, en `utils/orgVisibility.js`) para las
  dos lecturas públicas que arman la ficha: el directorio (`GET
  /organizations`) y "También transmiten" (`GET /broadcasts/match/:id`). Antes
  cada una nombraba sus columnas a mano; con nueve, la que se quedara atrás
  dejaría la ficha a medias según desde dónde se abriera. Lo que es solo para
  administrarla (el plan, el número del bot, `is_public`) no está en la lista,
  y tampoco sale al público de `GET /organizations/:id`, la que arma la página:
  ver "Lo que enseña su página", abajo.
- **La portada se recorta a banner** (3:1 en la página de una tienda, la
  franja de 120 px en la ficha). A su altura natural, una foto cuadrada o
  vertical se comía la pantalla.
- El correo y las direcciones se validan en los dos lados; el teléfono es
  texto libre de hasta 20 caracteres en el formulario, como el de un equipo.

### Privada es privada

Igual que una liga oculta, una organización privada no existe para el público:

- No sale en el directorio (`GET /organizations` filtra `is_public`).
- Su página (`/panel/organizacion/:id`, la que abre al tocar una tienda en el
  home, o la ficha de un medio a quien llega por la URL) responde "No
  encontramos esta organización", y su catálogo tampoco sale. 404
  y no 403, como la tarjeta de un jugador: a quien no debe verla no se le
  confirma que existe.
- Quien la administra y el admin de la plataforma la siguen viendo y editando:
  por eso `GET /organizations/:id` y el catálogo público llevan `optionalAuth`
  (`puedeVerOrganizacion`, en `utils/orgMembers.js`). A quien la administra, su
  página le dice si es pública o privada y quién la publica: desde su sesión la
  ve igual que siempre, y no tendría cómo saber que nadie más la ve.

### Lo que enseña su página

Hasta el 2026-11-08, `GET /organizations/:id` respondía la fila entera, y
cualquiera que abriera las herramientas del navegador en la vitrina de una
tienda veía si pagaba el plan Pro y hasta cuándo (PD-46). No le pasó a nadie
—la única tienda publicada ese día estaba en plan gratuito—, pero la ficha ya
decía que eso no era público y la página lo publicaba.

Ahora la respuesta se arma con dos listas cerradas (`organizacionParaQuienLaVe`,
en `utils/orgVisibility.js`), como la tarjeta del jugador:

- **A cualquiera que pueda abrirla**: quién es (nombre, tipo, logo, país,
  palomita) y su ficha (`CAMPOS_DE_FICHA`).
- **Además, a quien la administra y al admin de la plataforma**: si está
  publicada, el plan, su vencimiento y el número que CFBAMX le cargó. Es la
  misma pregunta que decide si una privada existe (`administraOrganizacion`,
  en `utils/orgMembers.js`). El panel de la tienda los enseña en Perfil.
- **A nadie, por aquí**: `whatsapp_phone_number_id`, el id que Meta le da al
  número. Solo lo lee el webhook del bot, y el admin lo ve en su propia lista
  (`GET /admin/organizations`).

Lo que se lee de la fila y no está en ninguna lista no sale: una columna nueva
en `organizations` no se publica hasta que alguien la agrega a propósito. El
`PUT` y el `POST` de la misma ruta responden con la misma forma —quien los usa
la administra—, porque el panel de la tienda reemplaza con eso lo que tenía.

**El botón de WhatsApp lo decide el backend.** La vitrina necesitaba el plan
para saber si enseñar "Consultar por WhatsApp", y por eso no bastaba con quitar
las columnas. Ahora el backend manda `storefront_whatsapp`: el número, solo si
es una tienda con el plan Pro vigente y su número cargado, y `null` en
cualquier otro caso. Al público le llega el número cuando el botón sale —que es
cuando la tienda quiere que le escriban— y nunca el porqué cuando no sale. La
regla del plan (`planProVigente`) es la misma que usa el webhook antes de
contestar: si fueran dos, el botón podría mandar al cliente con un bot callado.

### Para transmitir: publicada y verificada

La verificación sigue siendo **identidad, no licencia** (ver "Transmisiones"):
es el candado contra quien se registra con el nombre de un medio que no es. Y
publicar es lo que dice que la plataforma lo muestra; un medio privado con su
logo en la página de un partido sería un medio privado a la vista. Por eso
`POST /broadcasts` pide las dos.

Se resuelve al leer (regla 4): `GET /broadcasts/match/:matchId` aplica la misma
regla (`puedeTransmitirSql`, en `utils/orgVisibility.js`). Ocultar un medio o
quitarle la verificación lo saca de "También transmiten" sin borrar sus filas
de `match_broadcasts`, y vuelve solo cuando recupera las dos. Antes, quitarle la
verificación no lo sacaba de los partidos donde ya estaba.

### Los equipos independientes no se publican desde aquí

En la sección Organizaciones también salen los equipos sin liga, pero solo con
"Marcar verificada". Si salen en el home lo decide el propio equipo con
`teams.show_on_platform` ("Mostrar en el home", ver "Equipos independientes"),
sin aprobación de nadie, y eso no cambia. La fila dice "En el home" o "Fuera
del home" para que se vea, sin botón.

`organizations.is_public` solo se lee para medio, tienda, clínica y marca
(`TIPOS_PUBLICABLES`). Una liga se publica con `leagues.is_public` y un equipo
con `teams.show_on_platform` o por su liga; publicar u ocultar uno de esos por aquí contesta
400, porque escribir la columna dejaría una fila que dice lo que no hace.

### Un equipo de liga entra a la lista cuando se entrega

**Decidido el 2026-11-06, a pedido de Alfredo.** Un equipo creado por una liga
no salía en la sección Organizaciones ni después de entregado, así que no había
cómo verificarlo. El filtro preguntaba por `teams.league_id`, que se queda
puesta para siempre, y su razón era que a ese equipo lo administra su liga desde
su panel: justo lo que deja de ser cierto al entregarlo.

Ahora la pregunta es la misma que decide todo lo demás de un equipo entregado:
si hay alguien en `organization_members` (`orgTieneMiembrosSql`, junto a
`orgTieneMiembros()`, en `utils/orgMembers.js`).

| Equipo | En la sección Organizaciones |
|-|-|
| De liga, sin entregar | No sale: lo administra su liga |
| De liga, entregado | Sale, con "Marcar verificada" |
| Independiente | Sale, con "Marcar verificada" |
| Borrado | No sale (desde el 2026-12-06, PD-42) |

Borrar un equipo quita su fila de `teams` y deja la de `organizations`. Con el
`LEFT JOIN` de la lista, esa organización no tenía liga y salía como "Equipo
independiente", "Fuera del home" y con un botón para verificar algo que ya no
existe. Se filtra al leer (`t.id IS NOT NULL`) en vez de borrarla junto con el
equipo: no se reescribe nada y las que ya había se corrigen solas (regla 4). El
2026-12-06 eran 35 en `desarrollo-local` (el borrado de la sección 16 de
`invites-roles.e2e.mjs` deja una en cada corrida); en producción no se midió.

- **Lo que cuenta es que alguien reclame el link**, no que la liga lo genere:
  hasta ese momento el equipo sigue siendo de su liga. Y "entregado" es de ida,
  así que no sale de la lista. La excepción es la puerta de `DELETE
  /admin/users/:id` (ver "Quién puede eliminar un equipo"): sin miembros vuelve
  a quedar fuera, y conserva su insignia.
- **Es el mismo botón y la misma columna** que para un equipo independiente:
  `organizations.is_verified`, que todas las lecturas de un equipo ya traían de
  su organización, así que la palomita sale sola en su ficha, en su panel y en
  la página de un partido. Tampoco se publica desde aquí.
- **Su fila dice "Equipo de liga" y en qué ligas juega** (`league_teams`), todas
  si son varias. Hasta el 2026-12-29 decía "Equipo entregado" y la que lo creó
  (`teams.league_id`), aunque ya no jugara en ella; uno que ya no juega en ninguna
  dice "Equipo independiente".
- **"En el home" o "Fuera del home" sale en todos los equipos**, con el porqué al
  pasar el cursor: juega en una liga publicada, o lo decidió él. Lo calcula el
  backend con la misma regla del home (`in_home`). Antes un equipo de liga decía
  solo "Según su liga".
- **El nombre y el logo de un equipo se leen de `teams`** (regla 4), también
  para uno independiente. `PUT /manage/teams/:id` los edita ahí y no los copia a
  `organizations`, así que la fila enseñaba el logo del día que nació el
  equipo, o ninguno: de los 201 equipos de liga de `desarrollo-local`, 12 tenían
  otro logo en su organización. Justo la fila donde hay que reconocerlo.
- **"Ver" abre la ficha del equipo (`TeamInfoPanel`), la misma que ve el
  público**, encima de la lista y con lo que trae `team` en `GET
  /admin/organizations`; también para uno independiente. Antes abría
  `/panel/organizacion/:id`, que le enseñaba lo que quedó en `organizations`: el
  nombre y el logo de cuando nació, y "Todavía no agregó su información" con el
  perfil lleno. No se arregló allá porque `GET /organizations/:id` es público y
  no mira si la liga del equipo lo es: pegarle los datos de `teams` publicaría el
  contacto de los equipos de una liga privada. Una organización que se quedó sin
  equipo ya no sale en la lista (PD-42).

### Las que ya existían

Columna nueva, sin reusar la vieja (regla 4): `is_verified` sigue diciendo lo
que decía, ahora solo eso. `is_public` se llena **una vez** con `is_verified`
para medio, tienda, clínica y marca, así que al desplegar nadie se mueve: la
que estaba en el home queda publicada y verificada, y la que no, privada y sin
verificar. Liga y equipo quedan en `FALSE`, que no se lee.

Ese llenado puede quedarse en `config/schema/`, a diferencia del que pasó
`leagues.status` a `is_public`: aquel corría en cada arranque y volvía a
publicar las ligas que alguien había ocultado a mano, y por eso se quitó. Este
solo toca filas con `is_public` en NULL, y NULL existe únicamente en el arranque
que crea la columna, que en ese mismo paso queda `NOT NULL DEFAULT FALSE`.

### Endpoints

| Método | Ruta | Quién |
|-|-|-|
| PUT | `/admin/organizations/:id/publish` | Admin — publica (400 si es liga o equipo) |
| PUT | `/admin/organizations/:id/unpublish` | Admin — oculta (ídem) |
| PUT | `/admin/organizations/:id/verify` y `/unverify` | Admin — solo la insignia; ya no publica |
| GET | `/admin/organizations` | Admin — trae `is_public` y, de un equipo, `in_home`, `show_on_platform`, `league_id`, `league_name` (en qué ligas juega) y `team`, con lo que enseña su ficha. Un equipo de liga solo sale ya entregado |
| GET | `/organizations` | **Público** — el directorio: solo publicadas, con `is_verified` para la palomita y `CAMPOS_DE_FICHA` para la ficha |
| PUT | `/organizations/:id` | Dueño o administrador de la organización, o el admin — edita nombre, país, logo, descripción, sitio web, portada, redes y contacto (400 si es liga o equipo) |
| GET | `/organizations/:id` | Público si está publicada; si no, quien la administra o el admin (404 a los demás). El plan y si está publicada, solo para quien la administra o el admin; al público, el número del botón de WhatsApp (`storefront_whatsapp`) y solo si sale. Ver "Lo que enseña su página" |
| GET | `/products/organization/:id` | El mismo criterio que su página |
| GET | `/auth/me` | `organizations[].is_public`, para el control de "Transmitir" |

### Fuera de esta versión

- **Que la organización pida publicarse**, que el admin rechace la solicitud
  con un motivo, y los avisos de publicada y verificada, como en las ligas.
  Falta dónde avisarle: `notifications` acepta como `recipient_type` una liga,
  un equipo o una cuenta (`'user'`, desde el 2026-12-01), pero no un medio ni
  una tienda, así que no tienen bandeja. Anotado en "Siguiente alcance" de
  `docs/PENDIENTES.md`.
- **Que el dueño la oculte solo.** Una liga puede ("Ocultar mi liga"); una
  organización, hoy no.

## Transmisiones — un medio se suma a un partido

El único caso **ya construido** de una organización colaborando en el contenido
de otra, que es justo el punto 2 de "Roadmap — en construcción". Con una
diferencia que conviene tener clara: aquí el medio **se autoasigna**; la liga no
le da permiso, se entera después.

### Modelo

`match_broadcasts` — una fila por (partido, medio) con su link. La pareja es
única, así que volver a mandar el mismo par **edita la URL** en vez de duplicar.

Para sumarse, la organización tiene que ser `type = 'media'`, estar publicada
(`is_public`) **y** verificada (`is_verified`); desde el 2026-10-29 son dos
botones distintos, ver "Organizaciones: publicar y verificar". La decisión de
fondo está escrita en el código y conviene no revertirla por descuido: **la
verificación certifica quién es el medio, no que tenga derechos sobre ese
partido.** Es identidad, no licencia.

Y el partido tiene que estar publicado: desde el 2026-11-08, sumarse a un
borrador contesta 404, igual que su página. Ver "Qué partidos ve el medio", en
"El panel de un medio".

### El aviso a la liga sale una sola vez

Cuando un medio se suma por primera vez, a la bandeja de la liga le llega un
`broadcast_added` (in-app, sin push). **Editar el link después no vuelve a
avisar** — si no, cada corrección de una URL sería un aviso nuevo y la bandeja
se volvería inservible.

La liga se entera, pero no aprueba: el medio ya quedó puesto. El aviso dice que
el medio "se sumó a transmitir" el partido, con link o sin él. Hasta el
2026-11-08 decía que "agregó un enlace de transmisión" también cuando no había
ninguno, y sumarse sin link es lo más fácil desde el panel del medio.

### Endpoints — `routes/broadcasts.js` (`/api/broadcasts`)

| Método | Ruta | Quién |
|---|---|---|
| GET | `/match/:matchId` | **Público** — quién transmite este partido (solo medios publicados y verificados), con lo que enseña su ficha |
| GET | `/organization/:organizationId` | El medio o el admin — lo que está transmitiendo, con lo que su panel enseña de cada partido (escudos, marcador, fecha y su zona, liga, torneo, ronda, sede). Sin borradores |
| GET | `/organization/:organizationId/upcoming` | El medio o el admin — lo que se juega en las ligas públicas, con su transmisión si ya está en el partido. Ver "Sumarse desde el panel" |
| POST | `/` | El medio — se suma a un partido publicado (o edita su link); un borrador da 404 |
| DELETE | `/:id` | El medio — se quita |

El `GET` público va **sin sesión** a propósito: la ficha de un partido tiene que
poder decir quién lo transmite sin pedirle cuenta a nadie, igual que la tarjeta
del jugador.

### Frontend

`MatchBroadcasters.jsx` (quién transmite, para cualquiera) y
`MediaBroadcastControl.jsx` (el control para sumarse o quitarse, si administras
ese medio), los dos dentro de `MatchPage`. Desde el 2026-11-08 el medio también
ve sus transmisiones y se suma a lo que se juega desde su panel (ver "El panel
de un medio"); el control del partido no cambió.

El logo de un medio en "También transmiten" abre **su link para ese partido**,
si lo puso. Si no, abre su ficha encima del partido (`OrganizationInfoPanel`,
la misma que en el home) en vez de mandar a su página: quien está viendo un
partido no tiene por qué salirse de él para saber quién es el medio. Por eso
el `GET` público trae también el país y `CAMPOS_DE_FICHA` (descripción, sitio
web, portada, redes y contacto): lo mismo que el directorio del home ya muestra
de un medio publicado. La ficha se monta en
`document.body` y corta los toques, porque en esa pantalla deslizar el dedo
cambia de partido.

## Tiendas y bot de WhatsApp

Una organización de tipo tienda carga su inventario, y un bot atiende por
WhatsApp a quien le escriba: contesta precios, tallas y existencias leyendo ese
inventario, con Claude. Es **el único producto de pago de la plataforma que
cobra por sí mismo** — de hecho es lo único que hace el plan `pro`.

> **Estado: construido, no conectado (septiembre 2026).** Lo que falta son
> credenciales, no código: el número de WhatsApp Business
> (`WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_VERIFY_TOKEN`) y la llave con saldo de
> Anthropic (`ANTHROPIC_API_KEY`). Mientras no estén, el webhook **nunca se
> ejecuta** y el inventario funciona solo como catálogo público.

Desde el 2026-11-14 la vitrina también vende: botón Comprar, carrito y Mercado Pago
de cada tienda, apagado hasta su revisión legal. Ver "Compras en la vitrina".

### La vitrina de una tienda (2026-10-30)

Lo pidió Alfredo: la página pública de una tienda (`/panel/organizacion/:id`)
llevaba de fondo la cancha, como toda la app, y en una tienda la cancha se lee
infantil. Es **la única página pública que deja la cancha** (`StoreFront`, en
`OrganizationDetailPage.jsx`):

- **Una placa y un catálogo en blanco.** El logo y el nombre van sobre el verde
  de CFBAMX llevado casi a negro (`--sf-plate`, `#10271a`), y el catálogo va en
  blanco para que el color lo pongan los productos. CFBAMX se queda en voz
  baja: en ese verde, en el amarillo —solo en el sello de verificada y en el
  botón de WhatsApp—, en el nombre en Anton y en su logo del pie, que ahí mide
  148 px en vez de 360.
- **El fondo de cancha vive en el `body`**, y la barra de arriba y el pie están
  fuera de la página. Mientras la vitrina está abierta le pone `.is-storefront`
  al `body` —con `useLayoutEffect`, para que el primer cuadro no salga con
  cancha—, cambia el `theme-color` (la barra del navegador del celular) al
  verde de la placa y pone el nombre de la tienda en la pestaña. Todo se
  regresa al salir, también al pasar a su panel con "Administrar tienda": el
  panel de quien la administra no es lo que ve el público (ver "El panel de una
  tienda").
- **Lo de la tienda se ve entero.** El logo va sobre blanco y sin recortar: el
  círculo de antes le cortaba las esquinas a un logo cuadrado, y uno
  transparente se perdía sobre el fondo. Las fotos de producto van en un
  recuadro cuadrado, también sin recortar: son fotos de estudio, y a una
  prenda no se le cortan las mangas. Con `mix-blend-mode: multiply` el blanco
  de la foto toma el gris del recuadro.
- **Los precios de una fila quedan a la misma altura** aunque las
  descripciones midan distinto: van al pie de cada producto. Cerrado va sin
  ".00" ("$1,650") y con centavos lleva los dos (`catalogPrice`, en
  `utils/money.js`); antes salía "$850.5".
- **Sin emojis ni etiqueta de tipo.** El "STORE" que salía arriba del nombre
  era el valor crudo de `organizations.type`, en inglés.
- **Un catálogo vacío lo dice**, y a quien la administra le da "Administrar
  inventario". Si el catálogo no se pudo cargar también lo dice, en vez de un
  "no hay productos" que no es lo que pasó.

Lo que no cambió: qué se enseña (los mismos campos que la ficha, con
`redesDeOrganizacion` y `telDeOrganizacion`), quién ve qué, la regla del botón
de WhatsApp (plan Pro vigente y número cargado) ni la portada a 3:1. Las
imágenes se piden a Cloudinary al tamaño en que se ven (`imagenAjustada`).

### Inventario — dos listados, y por qué

`products` cuelga de una organización, y hay dos formas de leerlo:

- **Público** (`GET /products/organization/:id`) — filtra `is_active` **y**
  `show_on_platform`.
- **De gestión** (`.../manage`) — trae todo, incluido lo inactivo.

`show_on_platform` es la tienda diciendo *"esto sí es del nicho y quiero que se
vea en CFBAMX"*: una tienda deportiva vende mucho que no es americano.

**El bot NO filtra por `show_on_platform`, a propósito.** Atiende a cualquier
cliente que le escriba a ese número, sea o no del nicho, así que necesita ver
todo lo que la tienda vende (`is_active`). Filtrarlo ahí haría que el bot negara
productos que la tienda sí tiene enfrente.

### El bot

Un solo webhook para **todas** las tiendas: Meta manda en
`value.metadata.phone_number_id` qué número recibió el mensaje, y de ahí sale la
organización (`organizations.whatsapp_phone_number_id`). Así funciona la Cloud
API — no hay una URL de webhook por tienda.

- **Claude Haiku 4.5**, respuestas de 2 a 4 líneas, en español.
- El inventario se le pasa como **texto plano**, no JSON crudo — para que lo lea
  como lo leería un vendedor.
- Instrucción explícita de **no inventar precios ni existencias**, y de decirlo
  cuando no tenga el dato.
- `bot_messages` guarda el historial por (tienda, número del cliente); se le
  pasan los **10 últimos turnos** para que recuerde el mismo hilo.
- Solo mensajes de texto. Audio, imagen y los avisos de *delivered/read*
  responden 200 y se ignoran.
- El webhook responde 200 rápido pase lo que pase: si Meta no lo recibe,
  reintenta el mismo mensaje y el cliente recibiría respuestas duplicadas.
- Si falla la llamada a Claude, contesta "en un momento te atendemos" en vez de
  dejar al cliente sin nada.

**El cobro es el interruptor.** Si la organización no tiene `plan = 'pro'`
vigente, el bot **no contesta y se queda callado** — sin mensaje automático, a
propósito, para no meterle al cliente final un aviso interno de facturación. Hoy
el plan lo activa un admin a mano desde `/admin` (`PUT /admin/organizations/:id/plan`)
después de un pago fuera de la plataforma; automatizar eso es la Fase 2 del
roadmap de negocio. "Vigente" lo contesta `planProVigente` (`utils/orgVisibility.js`),
la misma función que decide si la vitrina lleva el botón de WhatsApp.

### Dos cosas de `bot_messages`

**La tabla faltaba.** `bot.js` se escribió asumiéndola y nunca se creó en
`db.js`. No se había notado porque el bot no está conectado, pero el día que lo
estuviera el `SELECT` habría tronado con *relation "bot_messages" does not
exist*, el webhook no habría respondido 200 y Meta habría reintentado el mismo
mensaje en ciclo — con 500 en Sentry sin relación obvia con la causa. Se agregó
el 2026-09-17.

**Guarda datos personales de terceros.** Ahí quedan el teléfono y la
conversación completa de **clientes de la tienda**: gente que no tiene cuenta en
la plataforma y que nunca aceptó nada nuestro. Además no hay borrado por
antigüedad, así que la tabla crece sin límite. Qué se guarda y por cuánto tiempo
tienen que estar cubiertos en el Aviso de Privacidad **antes** de conectar el
bot.

### Endpoints — `routes/products.js` y `routes/bot.js`

| Método | Ruta | Quién |
|---|---|---|
| GET | `/api/products/organization/:id` | **Público** — solo activo y del nicho |
| GET | `/api/products/organization/:id/manage` | La tienda — todo su inventario |
| POST | `/api/products/organization/:id` | La tienda — alta |
| PUT DELETE | `/api/products/:id` | La tienda — edita o borra |
| GET | `/api/bot/webhook` | **Meta** — verificación del webhook, una sola vez |
| POST | `/api/bot/webhook` | **Meta** — mensaje entrante |

### Pendiente

- Conseguir el número de WhatsApp Business y cargar la cuenta de Anthropic — es
  lo único que separa al bot de funcionar.
- Borrado por antigüedad de `bot_messages`.
- Cubrir el bot en el Aviso de Privacidad (ver "Pendientes abiertos").
- Checkout self-serve que reemplace la activación manual del plan (Fase 2 del
  roadmap de negocio).

## Compras en la vitrina

Definido el 2026-11-14, a pedido de Alfredo: la vitrina de una tienda deja de ser solo un
catálogo. Cada producto lleva **Comprar**, hay un **carrito** y se paga con **Mercado Pago**,
sin salir de CFBAMX más que para pagar. Es la "fase siguiente" que dejaron pendiente los
premios por acertar el 2026-11-12.

El dinero **no pasa por CFBAMX**: cada tienda conecta su propia cuenta de Mercado Pago y el
pago le llega directo. CFBAMX publica la vitrina, arma el pedido y le pregunta a Mercado Pago
si ya se pagó; nada más.

Como los premios, **se construye completo y sale apagado**: comprar y vender toca lo fiscal, lo
de PROFECO y los datos de personas sin cuenta. Ver "Antes de prenderlo".

Lo que había en producción al definirlo, contado con la API pública: dos tiendas públicas.
Deportes Cancún, con 3 productos —todos con precio, 10 piezas y "S, M, L, XL" en un solo
campo—, sin verificar; y TACHONES CANCÚN, verificada y sin productos. Con la regla de "Quién
vende", ese día ninguna podía vender.

### Lo que decidió Alfredo

En una tanda de cuatro preguntas:

1. **Mercado Pago de cada tienda.** Se descartó que CFBAMX cobrara todo y le pagara a cada
   tienda: lo habría vuelto intermediario ante el SAT —retenerles impuestos a las tiendas y
   reportarlas cada mes— y responsable de devoluciones y contracargos. Stripe hace lo mismo,
   pero en México pocas tiendas chicas tienen cuenta ahí. Con Mercado Pago, las devoluciones y
   la factura son de la tienda, como en su mostrador.
2. **Sin comisión por ahora.** El porcentaje existe, vive en Panel Admin y nace en 0. Mientras
   sea 0, CFBAMX no tiene ingresos por intermediar.
3. **Tres formas de entrega**: recoger en la tienda, envío a domicilio y **entrega en un
   partido**, que es lo que solo CFBAMX puede ofrecer. Cada tienda escoge cuáles da. "Lo
   acuerdan por WhatsApp" se descartó: un pedido tiene que decir cómo llega.
4. **Se compra sin cuenta**, pero al comprar se ofrece entrar o crearla, "porque da más
   confianza". Es la regla 9 —a quien viene a pagar no se le pide cuenta— con la puerta abierta.

### Quién vende

Una tienda **publicada y verificada** —la regla de los premios, `puedePremiar`
(`utils/orgVisibility.js`)— que además tiene:

- **Mercado Pago conectado**;
- su **domicilio** y un **teléfono**, porque PROFECO pide decir quién vende y dónde
  encontrarlo antes de cobrar;
- su **política de cambios y devoluciones**, por lo mismo;
- al menos **una forma de entrega** lista;
- y al menos **un producto que se pueda comprar** (abajo).

Es `puedeVender`, y se resuelve al leer (regla 4): si CFBAMX oculta a la tienda o le quita la
verificación, el botón Comprar desaparece de su vitrina en ese momento, sin tocar una fila. Los
pedidos que ya existen siguen: son ventas pagadas.

### Qué se puede comprar

Un producto **activo, en la vitrina, con precio y en pesos**. "Precio a consultar" se queda como
está, sin botón: no se le puede cobrar a nadie un precio que no existe. El precio es el que paga
el comprador, **con IVA incluido** (lo dice la ventana del producto), porque así lo pide
PROFECO.

Las **tallas** salen de "Tallas o variantes", separadas por coma: "S, M, L, XL" son cuatro
opciones, y con más de una el comprador elige. Con una sola no hay nada que elegir. No hay
migración: el texto que ya estaba se lee así (regla 4).

### Existencias, también por talla

Las existencias de un producto pueden ir **por talla**, y es opcional: en la ventana del producto
cada talla lleva su casilla, y vacías siguen funcionando como hoy, con un solo número. Una tienda
de jerseys se queda sin M antes que sin L, y vender una M que no existe obliga a reembolsar.
Viven en `products.size_stock` (`{"S": 2, "M": 0}`); cuando están, `stock` es su suma, para que
el bot, el panel y "Agotado" sigan leyendo la misma columna.

**Bajan cuando Mercado Pago aprueba el pago**, no al llenar el carrito. Apartar piezas obligaría
a soltarlas solas —un cron o un carrito abandonado con la última pieza atorada— y hoy no hay
volumen que lo justifique. El costo es un caso raro: si dos personas pagan la última pieza, el
segundo pedido sale **"Sin existencias"** en ese producto, para que la tienda decida si lo
consigue o lo cancela. Bajan en la misma sentencia que registra el pago, así que un aviso de
Mercado Pago que llega dos veces no las descuenta dos veces; cada salida queda escrita
(`store_order_stock_moves`), y **cancelar antes de entregar las regresa**. Si una talla no
alcanza, ese producto entero queda "Sin existencias" en el pedido: es una sola pregunta por
producto.

### El carrito

**Uno por tienda**, guardado en el navegador de quien compra: no pide cuenta y sobrevive a
recargar. Cada tienda cobra por separado en su propio Mercado Pago, así que un carrito con dos
tiendas serían dos pagos de todas formas.

En la vitrina, **Comprar** abre una ventana con la foto, la talla y la cantidad, y dos botones:
"Agregar al carrito" y "Comprar ahora". Mientras el carrito tiene algo, una **barra fija abajo**
dice cuántas piezas lleva y lo abre como panel lateral: en el teléfono es la única forma de verlo
sin regresar arriba. Lo que guarda el navegador no se le cree: antes de pagar, el servidor vuelve
a leer precios y existencias (`/quote`) y, si algo cambió, la pantalla lo dice antes del botón de
pagar.

Se guarda en el navegador **en el momento**, no dentro del `setState` de React: React tira las
actualizaciones de un componente que se desmonta, y "Pagar" vacía el carrito justo antes de irse.
Hasta el 2026-11-14, cuando Mercado Pago no abría y la compra saltaba a la página del pedido, el
carrito se quedaba lleno con un pedido ya hecho (`components/shop/useCarrito.js`).

### La compra: sin cuenta, o con la tuya

`/panel/organizacion/:id/compra`, la misma ruta de la vitrina. Una sola página, de arriba abajo:

1. **Sin sesión, primero se elige**: "Seguir sin cuenta" o "Entrar o crear cuenta". Al entrar o
   crearla, `Login` y `Register` regresan a la compra (`state.from`) con nombre y correo ya
   puestos.
2. **Tus datos**: nombre y WhatsApp, obligatorios; correo, opcional. El WhatsApp es por donde la
   tienda te encuentra: producción no manda correos (PD-38).
3. **La entrega**: las que ofrezca la tienda (abajo).
4. **El resumen**: productos, envío y total; quién vende —nombre, domicilio y teléfono— y su
   política de devoluciones. Es lo que PROFECO pide enseñar antes de cobrar.
5. **"Pagar con Mercado Pago"**: el pedido se crea en ese momento y el navegador se va a Mercado
   Pago. Si Mercado Pago no abre, el pedido ya quedó guardado: la compra salta a su página, que
   dice "No pudimos abrir Mercado Pago" encima de su "Pagar", y el carrito se vacía igual.

### Mercado Pago: el dinero va directo a la tienda

**Conectar.** Desde su panel, la tienda aprieta "Conectar Mercado Pago", entra a su cuenta en la
página de Mercado Pago y autoriza a CFBAMX a cobrar a su nombre. Mercado Pago regresa a
`/mercadopago/conectar`, que le pasa el código al backend con la sesión, y el backend lo cambia
por el permiso. **Lo conecta solo un dueño de verdad** (permiso `cobros`), y **tampoco el admin de
CFBAMX**, que en las demás guardas pasa como dueño: quien conecta decide a dónde va el dinero, y
un administrador de la tienda podría mandarlo a su propia cuenta.

**Cobrar.** Cada pedido abre un cobro de Mercado Pago **a nombre de la tienda**, con su permiso:
los productos al precio que el servidor acaba de leer, el envío como un renglón más, la
referencia `cfbamx-<pedido>`, el regreso a la página del pedido y la comisión cuando no sea 0. El
cobro vence a las **72 horas**, y con él la ficha de OXXO.

**Saber que se pagó.** Mercado Pago avisa a `/api/shop/mercadopago/webhook`. El backend revisa
la **firma** del aviso, le **pregunta el pago** a Mercado Pago con el permiso de la tienda —nunca le
cree al aviso solo— y comprueba que la referencia, la moneda y el monto sean los del pedido. Al
regresar de Mercado Pago, la página del pedido hace la misma pregunta con el `payment_id` que trae
la dirección: si Render estaba dormido (PD-03) y el aviso tarda, el comprador igual ve su pago.

**Las llaves de la tienda van cifradas** (AES-256-GCM, `node:crypto`, con `MP_TOKEN_KEY`): con
ellas se cobra y se reembolsa a nombre de la tienda. Nunca salen del backend. Desconectar las
borra y deja el renglón, con quién y cuándo. El permiso vence y se renueva solo antes de usarse;
si Mercado Pago ya no lo renueva, la tienda deja de vender y su panel le pide reconectar.

**Sin librería de Mercado Pago**: son cinco llamadas con `fetch` (cambiar el código, renovar,
abrir el cobro, preguntar un pago, reembolsar). `MP_API_BASE` permite apuntarlas a un Mercado
Pago de mentira en las pruebas.

**La comisión** se le pide a Mercado Pago en cada cobro (`marketplace_fee`), y Mercado Pago la
separa sola. Cada pedido guarda el porcentaje y el monto que le tocaron. Hoy es 0 y no viaja.

### Las tres entregas

- **Recoger en la tienda**: su domicilio y su horario.
- **Envío a domicilio**: una dirección de México (calle y número, colonia, código postal de cinco
  dígitos, ciudad, estado de `utils/mexicoStates.js` y referencias), un costo fijo que pone la
  tienda y, si quiere, "gratis desde" un monto. Al marcarlo Enviado, la tienda escribe la
  paquetería y la guía. Envía a todo el país: los costos por zona quedaron fuera.
- **Entrega en un partido**: la tienda marca en su panel los partidos donde va a estar, con una
  nota ("puesto junto a la taquilla"). Son partidos públicos, que no son borrador, con fecha, en
  los próximos 30 días. El comprador elige uno, y **el pedido cierra 3 horas antes del partido**
  para que la tienda alcance a prepararlo. La página del pedido enseña la sede. Si el partido
  cambia de fecha, el pedido lo sigue, porque guarda el partido y no la fecha; si se borra, queda
  la copia de cómo se prometió.

### El pedido

`/pedido/:token`. **El link es la credencial**, como el estado de cuenta del papá (regla 9): quien
lo tiene ve el pedido, sin cuenta. El token son 24 bytes al azar; el número que se dice en voz
alta es el id del pedido.

La página enseña el estado, los productos, el total, la entrega, la política de devoluciones, la
tienda con su contacto y **"Avisar a la tienda por WhatsApp"**, con el mensaje ya escrito. Un pedido
sin pagar trae "Pagar" otra vez, **con la cuenta de Mercado Pago con la que se hizo**: ahí vive su
pago, y con ella se le pregunta. Si la tienda ya conectó otra, ese pedido no se cobra —el pago se
le preguntaría a la cuenta de antes, que ya no tiene llaves, y nunca quedaría registrado— y su
página lo dice (`pay_blocked: 'account_changed'`) con "Hacer mi pedido de nuevo" en vez de un
"Pagar" que siempre fallaría; si esperaba una ficha de OXXO, le pide avisar a la tienda si ya la
pagó (ver PD-48).

| Estado | Cuándo |
|-|-|
| Esperando pago | Recién creado, o se cerró Mercado Pago sin pagar |
| Pago pendiente | Mercado Pago dice que espera el pago (ficha de OXXO, o en revisión) |
| Pago rechazado | El último intento se rechazó; se puede volver a intentar |
| Pagado, por preparar | Mercado Pago lo aprobó |
| Listo para recoger · Listo para entregar en el partido | La tienda lo marcó |
| Enviado | La tienda lo marcó, con paquetería y guía |
| Entregado | La tienda lo marcó |
| Cancelado · Reembolsado | La tienda lo canceló; Mercado Pago confirmó el reembolso |
| Contracargo | El comprador desconoció el cargo con su banco |
| Vencido | Sin pagar a las 72 horas |

**Cada cambio es un renglón que no se edita** (`store_order_events`): pagado, listo, enviado,
entregado, cancelado, reembolsado, con quién y cuándo. El estado es la cuenta de esos renglones,
como el interruptor y los libros de dinero (regla 5); "Vencido" ni siquiera se escribe: se calcula
al leer, sin cron. Un índice único no deja dos "pagado" en el mismo pedido: si llegara un segundo
pago aprobado —alguien pagó dos veces—, se guarda como **pago repetido** para que la tienda
reembolse uno.

**El pedido guarda copia de lo que se prometió**: el precio de cada producto, la dirección, el
domicilio y el horario de la tienda, el partido y su nota, la política de devoluciones y la
comisión. Es la excepción a "se resuelve al leer", con la misma razón que el premio: una promesa
se guarda como se hizo. Por eso `product_id` es `SET NULL` y el pedido no se va con el producto.
Una tienda con pedidos no se puede borrar (`RESTRICT`): son registros de una venta.

**Con sesión**, el pedido nace en tu cuenta y sale en **Mis pedidos** (`/pedidos`), con una celda en
Mi panel. Un pedido que hiciste sin cuenta se guarda en ella abriendo su link con la sesión puesta
("Guardar en mis pedidos", que deja su renglón). **No se juntan pedidos por correo**: hoy los
correos no se verifican (PD-38), y cualquiera podría crear una cuenta con el correo de otro y ver
sus direcciones.

### Cancelar y reembolsar

Cancela **la tienda**, con **reembolso completo** por Mercado Pago, mientras no se haya entregado;
las existencias regresan. El comprador que quiere cancelar se lo pide por WhatsApp. Un reembolso
que la tienda haga directo en Mercado Pago también llega por el aviso y deja el pedido
Reembolsado. Sin reembolsos parciales.

Si la tienda desconecta Mercado Pago, sus pedidos pagados se reembolsan desde su cuenta de Mercado
Pago: CFBAMX ya no tiene su permiso. Reconectar —aunque sea la misma cuenta— es una conexión
nueva, y los pedidos de la anterior se quedan con ella: los sin pagar ya no se cobran (arriba, "El
pedido"), y una ficha de OXXO que se pague después ya no se puede confirmar aquí (PD-48).

### Cómo se entera cada quien

Sin correo y sin bandeja en esta versión: producción no manda correos (PD-38) y una tienda no
tiene bandeja.

- **La tienda**: Mercado Pago le avisa de cada pago, como de cualquier venta, y su panel le pone
  en amarillo los pedidos por preparar, con su número en la barra.
- **Por WhatsApp, en los dos sentidos, con el mensaje ya escrito**: el comprador tiene "Avisar a
  la tienda", y cada cambio en el panel de la tienda ofrece "Avisarle por WhatsApp" con el estado y
  el link del pedido. Es un enlace `wa.me`, sin la API de WhatsApp: no cuesta ni pide nada.
- **El comprador**: el link de su pedido, y Mis pedidos si tiene cuenta.

### Lo que ve cada quien

- **La tienda** ve de sus pedidos lo que necesita para entregar: nombre, WhatsApp, correo si lo
  dio, la dirección si es envío, y qué compró. No ve nada más de esa persona ni de su cuenta.
- **El comprador**, su pedido por el link, o todos en Mis pedidos.
- **El admin de CFBAMX**, en Panel Admin, cuántas tiendas venden, cuántos pedidos y por cuánto; no
  los datos de los compradores.
- **Nadie** ve los datos de la tarjeta: se capturan en Mercado Pago.

### El panel de la tienda: Pedidos y Cobro y entrega

Dos secciones nuevas, con las piezas de siempre (`components/admin/`):

- **Pedidos** — el marcador (por preparar, en amarillo; listos o enviados; entregados; esperando
  pago; cancelados) filtra la tabla. La ventana de un pedido trae al comprador con su botón de
  WhatsApp, los productos con su talla (y "Sin existencias" si tocó), la entrega, el pago y la
  historia. Una acción a la vista —"Marcar listo", "Marcar enviado" o "Marcar entregado"— y
  "Cancelar y reembolsar" en `⋯`, en rojo, con `ConfirmDialog`. Permiso `pedidos`: dueño y
  administrador.
- **Cobro y entrega** — arriba, **lo que le falta para vender**, renglón por renglón; abajo,
  Mercado Pago (conectar o desconectar, solo un dueño), domicilio, teléfono, horario, las tres
  entregas con su costo, la política de devoluciones y los partidos donde va a estar.

El Resumen gana "Pedidos por preparar" y la misma lista de lo que falta.

### Panel Admin → Compras

El botón para prenderlas y apagarlas —`platform_switches`, la tabla de los premios, con la clave
`store_purchases`—, la **comisión** —`platform_settings`: cada cambio es una fila, con quién y cuándo,
y sin filas es 0—, los conteos de arriba y "Antes de prenderlo" en amarillo. Cambiar la comisión
pide confirmar y recuerda que cobrarla vuelve a CFBAMX intermediario con ingresos.

### Apagadas

- No hay Comprar ni carrito, y las rutas de comprar contestan 404. La que la vitrina pregunta
  en cada visita, `GET /shop/stores/:id`, contesta `{ selling: false }`, como los premios
  apagados: un 404 ahí ensuciaba la consola de cada navegador (PD-49, cerrado el 2026-12-06).
- La tienda no ve sus secciones nuevas, **salvo Pedidos si ya tiene pedidos**. La ventana de un
  producto sí trae las existencias por talla, opcionales, y la nota de que el precio es con IVA
  incluido: son del catálogo, no de vender.
- **Un pedido ya hecho sigue abierto** para su comprador y su tienda, y los avisos de Mercado Pago
  se siguen registrando: es una venta pagada, y esconderla dejaría al comprador sin su link.

Tampoco existen si al backend le falta alguna variable de Mercado Pago (`MP_CLIENT_ID`,
`MP_CLIENT_SECRET`, `MP_WEBHOOK_SECRET`, `MP_TOKEN_KEY`, `SITE_URL`, `API_PUBLIC_URL`): falla
cerrado, como `emailAvailable()`, y Panel Admin lo dice.

### Antes de prenderlo

1. **Revisión fiscal** con un contador: aun sin comisión, CFBAMX conecta compras entre terceros, y
   el régimen de plataformas digitales cambió en 2026.
2. **Revisión legal** de lo de PROFECO —lo que se enseña antes de pagar— y de los dos textos de
   abajo.
3. **Una sección en los Términos** (`pages/TermsOfService.jsx`), con su fecha nueva. Borrador:

   > **Compras en las tiendas.** Algunas tiendas publicadas y verificadas en CFBAMX venden sus
   > productos desde su vitrina. La compra es entre tú y la tienda: ella fija el precio, con IVA
   > incluido, las formas de entrega, su costo y su política de cambios y devoluciones, que ves
   > antes de pagar; ella te entrega el producto, te da la factura y atiende cambios, devoluciones
   > y garantías. El pago lo procesa Mercado Pago y llega directo a la cuenta de la tienda: CFBAMX
   > no recibe ese dinero, no vende los productos y no garantiza su existencia, calidad ni entrega.
   > Tu pedido tiene un enlace propio: quien lo tenga puede verlo, así que no lo compartas. Si la
   > tienda cancela un pedido pagado, te reembolsa por Mercado Pago, en sus plazos.

4. **Un apartado en el Aviso de Privacidad** (`pages/PrivacyPolicy.jsx`). Borrador:

   > **Si compras en una tienda.** Para registrar tu pedido te pedimos tu nombre, tu WhatsApp y, si
   > quieres, tu correo; si eliges envío a domicilio, tu dirección. Se los entregamos a la tienda
   > que te vende, porque los necesita para entregarte lo que compraste y contactarte. Los datos
   > de tu tarjeta los capturas en Mercado Pago: CFBAMX no los recibe ni los guarda. Conservamos el
   > pedido como registro de la compra.

5. **Una vuelta con las credenciales de prueba de Mercado Pago**: una aplicación en Mercado Pago
   Developers (Checkout Pro, con conexión de cuentas de vendedores) y dos usuarios de prueba,
   vendedor y comprador, con sus llaves en el `.env` local. Conectar, una tarjeta aprobada, una
   ficha de OXXO pendiente, una rechazada y un reembolso. Todo lo demás se verificó contra el
   Mercado Pago de mentira; esto es lo que comprueba que el de verdad contesta como se supuso.
6. **Las llaves de producción** de Mercado Pago en Render, con la URL del aviso dada de alta en la
   aplicación.
7. **Una compra real pequeña** de punta a punta, con una tienda verificada.
8. Prenderlas en **Panel Admin → Compras**.

### Fase 2

Va después de que lo de arriba esté verificado:

- **El premio se aplica solo.** Con sesión y con los premios prendidos, si ganaste un premio de
  esa tienda en un producto de tu carrito, el descuento se aplica a una pieza, sobre el menor entre
  el precio que se prometió y el de hoy: subir el precio no se come el premio. El canje se guarda al
  aprobarse el pago, con el pedido (`prediction_prize_redemptions.order_id`); si el pedido se
  cancela, el canje se anula (`voided_at`) y el premio vuelve, porque no se entregó nada.
- **Un aviso en Mis notificaciones** para quien compró con cuenta: listo, enviado, entregado o
  cancelado, calculado de los renglones del pedido, con su lugar en `utils/catalogoDeAvisos.js`.
- **Los correos**, cuando producción pueda mandarlos (PD-38): a la tienda, "pedido pagado"; al
  comprador, su pedido con el link.

### Endpoints

`routes/shop.js` (`/api/shop`), lo público y lo del comprador:

| Método | Ruta | Quién | Para qué |
|---|---|---|---|
| GET | `/status` | Público | `{ enabled }` |
| GET | `/stores/:organizationId` | Público | Si vende, sus entregas, sus partidos, su domicilio y su política |
| POST | `/stores/:organizationId/quote` | Público | Revisar un carrito, sin escribir |
| POST | `/stores/:organizationId/orders` | Público, sesión opcional | Crear el pedido y abrir Mercado Pago |
| GET | `/orders/:token` | El link | El pedido; con `payment_id`, le pregunta el pago a Mercado Pago |
| POST | `/orders/:token/pay` | El link | Abrir Mercado Pago otra vez |
| POST | `/orders/:token/claim` | El link, con sesión | Guardarlo en tu cuenta |
| GET | `/mine` | Con sesión | Tus pedidos |
| POST | `/mercadopago/webhook` | Mercado Pago | El aviso de un pago |

`routes/storeSales.js` (`/api/store-sales`), el panel de la tienda:

| Método | Ruta | Permiso | Para qué |
|---|---|---|---|
| GET | `/:organizationId` | `pedidos` | Ajustes, Mercado Pago, lo que falta, sus puestos |
| PUT | `/:organizationId/settings` | `pedidos` | Guardar los ajustes |
| POST | `/:organizationId/mercadopago/link` | `cobros` | El enlace para conectar |
| POST | `/:organizationId/mercadopago/connect` | `cobros` | Cambiar el código por el permiso |
| POST | `/:organizationId/mercadopago/disconnect` | `cobros` | Desconectar |
| GET | `/:organizationId/matches` | `pedidos` | Partidos donde puede poner un puesto |
| POST | `/:organizationId/stands` | `pedidos` | Poner un puesto en un partido |
| POST | `/:organizationId/stands/:standId/withdraw` | `pedidos` | Quitarlo |
| GET | `/:organizationId/orders` | `pedidos` | Sus pedidos |
| GET | `/:organizationId/orders/:orderId` | `pedidos` | Un pedido, con el comprador |
| POST | `/:organizationId/orders/:orderId/:action` | `pedidos` | `ready`, `shipped`, `delivered` o `cancel` |

Panel Admin: `GET /api/admin/shop` y `PUT /api/admin/settings/:key`; el botón es el mismo `PUT
/api/admin/switches/:key` de los premios.

Límites: crear un pedido y volver a pagar, 20 cada 15 minutos por IP (`orderLimiter`): quien compra
hace uno o dos, y así puede reintentar varias veces un pago rechazado; revisar un carrito, 60 por
minuto; ver un pedido, 30 por minuto, como el estado de cuenta del papá.

### Esquema

En `config/schema/10-prizes-and-store-sales.js`: `store_sales_settings` (una fila por tienda), `store_payment_accounts`
(cada conexión, con sus llaves cifradas), `store_match_stands`, `store_orders`, `store_order_items`,
`store_order_events`, `store_order_stock_moves` y `platform_settings`; `products.size_stock`; y
`store_purchases` en el `CHECK` de `platform_switches`. Crear un pedido —el pedido, sus productos y su
primer renglón— es una sola sentencia con CTEs, y aprobar un pago —el renglón y las existencias—
también (ver "Una transacción real no se reparte" en CLAUDE.md).

Las listas que viajan —formas de entrega, tipos de renglón, estados— están en el `CHECK`, en
`utils/compras.js` del backend y en el del frontend, y una prueba falla si uno cambia solo (regla 6).

### Frontend

- La vitrina (`OrganizationDetailPage.jsx`) lleva Comprar y el carrito, de `components/shop/`.
- `pages/CheckoutPage.jsx` — la compra.
- `pages/OrderPage.jsx` — el pedido, con el link.
- `pages/MyOrders.jsx` — Mis pedidos.
- `pages/MercadoPagoConnect.jsx` — a donde regresa Mercado Pago al conectar.
- `StoreOrdersSection.jsx` y `StoreSalesSection.jsx` en el panel de la tienda, y
  `AdminShopSection.jsx` en Panel Admin.
- Las cuentas y los textos —totales, tallas, estados, mensajes de WhatsApp— en `utils/compras.js`,
  con sus pruebas.

Se prueba con `tests/unit/compras.test.mjs` en los dos lados y con la suite `compras.e2e.mjs`, que
corre contra un **Mercado Pago de mentira** (`tests/fakes/mercadoPago.mjs`): conecta una tienda,
compra sin cuenta y con cuenta en las tres entregas, aprueba, deja pendiente y rechaza pagos, repite
avisos, cancela con reembolso y prueba quién puede qué. Con las credenciales de prueba de Mercado
Pago se repite una vez contra el de verdad.

### Fuera de esta versión

- Un carrito con varias tiendas, y apartar piezas mientras se paga.
- Que el comprador cancele solo, y los reembolsos parciales.
- Envío por zonas, o con una paquetería conectada; pagar al recoger.
- Que CFBAMX emita factura: la pide el comprador a la tienda.
- Cupones, y una comisión distinta por tienda.
- Que el bot de WhatsApp venda.
- Deshacer un "listo" o un "entregado" marcado por error.

## Panel Admin

`/admin` es desde donde se opera la plataforma: qué ligas publicar, qué organizaciones
verificar, quién entró, cómo van los patrocinadores, si los premios por acertar están
prendidos, qué le avisa la app a la gente y si el cron sigue vivo. **Rehecho el
2026-11-06**, cuando Alfredo pidió que se viera como un panel profesional. Lo que había
funcionaba, pero eran seis pestañas dentro de la tarjeta negra, tarjetas verdes con emojis,
listas de cientos de filas sin buscador y cuatro o cinco botones repetidos en cada renglón.

### Una herramienta, no una página

Ocupa todo el ancho, sin la cancha alrededor: una tarjeta flotando sobre el pasto se lee
como una página más del sitio. La barra lateral va en verde noche (`--mp-noche`, el del
calendario) y dobla hacia arriba para formar una L con la banda de cada sección; el trabajo
va en un lienzo negro neutro (`--ws-surface`), donde los logos y los datos no compiten con
el fondo. El pie de la app no sale aquí, igual que la barra de patrocinadores.

Todas las secciones tienen la misma forma, **el marcador arriba y el trabajo abajo**, para
que moverse entre ellas no obligue a volver a aprender dónde está cada cosa:

| Sección | Marcador | Trabajo |
|-|-|-|
| Resumen | Usuarios, ligas, equipos, partidos, visitas, visitantes únicos | Lo que te toca atender, y cuatro gráficas en un solo tablero |
| Ligas | Registradas, solicitudes, públicas, privadas, verificadas | Tabla, con las solicitudes arriba |
| Organizaciones | Registradas, sin verificar y una celda por tipo con filas | Tabla |
| Usuarios | Registrados, nuevos este mes, dueños de liga, administradores | Tabla. Desde el "⋯" de una cuenta, "Agregar a una organización" sin link (ver "Sin link: el Panel Admin agrega a una cuenta que ya existe") |
| Patrocinadores | Lugares ocupados, impresiones, clics, CTR | Los cuatro lugares de la barra lateral |
| Premios | Si están prendidos y desde cuándo, premios puestos, tiendas que pueden ponerlos | El botón para prenderlos o apagarlos, qué cambia y quién los movió (ver "Premios por acertar" → "El interruptor") |
| Compras | Si están prendidas, tiendas que venden, con Mercado Pago, pedidos pagados en 30 días y su monto, la comisión | El botón, la comisión y quién movió cada uno (ver "Compras en la vitrina") |
| Notificaciones | Avisos que existen, y a quién le llegan: al aficionado, a la liga, al equipo, por correo | El catálogo, por tema (ver abajo) |
| Cron | Estado, última llamada, cadencia, llamadas hoy, cobranza de hoy | Los últimos 14 días |

El alcance de cada patrocinador estaba en Estadísticas, lejos del logo al que se refiere.
Ahora vive adentro de su lugar, y el Resumen ya no lo repite.

### Las celdas del marcador son los filtros

En Ligas, Organizaciones, Usuarios y Notificaciones cada celda filtra la tabla. El número de "Públicas" y un
filtro "Públicas" serían dos renglones diciendo lo mismo: es un solo control. El filtro vive
en la dirección (`?filtro=`), así que recargar no te saca de donde estabas y "Revisar", en
el Resumen, llega ya filtrado.

### Cada color tiene un solo trabajo

- **Amarillo: esto te toca a ti.** Los avisos de la barra lateral, las cifras pendientes, la
  acción principal. Un estado que no pide nada, como ser administrador, no va en amarillo.
- **Verde: datos.** Las marcas de las gráficas, en `--field` un paso más claro (`#46a34d`,
  validado sobre el lienzo). La línea de crecimiento no se veía porque era verde sobre
  tarjetas verdes; el problema era el fondo, no el color.
- **Rojo: lo que no se deshace.**

Un estado siempre lleva su palabra junto al punto: el color solo no dice nada a quien no lo
distingue.

### Una fila no es una botonera

Cada renglón lleva "Ver" y un menú `⋯`. Solo lo que pide una decisión saca su botón a la
vista:

- **Una solicitud de publicación** trae "Publicar". "Rechazar solicitud" va en el menú: abre
  un diálogo que exige el motivo, y un segundo botón le quitaba al nombre de la liga la
  mitad de su columna en una laptop.
- **Una organización sin verificar** trae "Marcar verificada" solo en el filtro "Sin
  verificar", que es la cola de trabajo. En la lista completa ese botón era una pared: 122
  de 126 filas en `desarrollo-local`.

Borrar una liga, un usuario o un patrocinador pasa por `ConfirmDialog`. Antes un error del
servidor ahí se perdía y la ventana se quedaba abierta sin decir nada.

El menú se maneja con el teclado: al abrirse, el foco entra a su primera opción, las flechas
lo recorren y Escape lo cierra y regresa al botón. **Hasta el 2026-11-07 no pasaba:** el menú
nace con `visibility: hidden` mientras se mide, y el foco se pedía en ese momento, a un
elemento escondido; se quedaba en el botón y ni Escape ni las flechas hacían nada. Salió al
probar el panel de una liga, que usa la misma pieza. **Y hasta el 2026-11-08 se abría 15 px a
la izquierda de su botón** en cualquier página más alta que la pantalla: medía la ventana con
`window.innerWidth`, que cuenta la barra de desplazamiento. Salió al probar "+ Registrar" en Mi
panel, que es el mismo menú.

### Por qué `?seccion=` y no una ruta

`ErrorBoundary` lleva `key={location.pathname}` en `App.jsx`, y una ruta por sección
desmontaría el panel entero en cada clic. Con `?seccion=` el panel pide todo una vez al abrir
y se queda con ello: moverse es instantáneo, y los avisos de la barra lateral dicen lo mismo
que las tablas. Después de una acción se recarga solo la fuente que cambió, sin borrar la
anterior, para que la tabla no parpadee.

### Lo que la pantalla resuelve al leer

- **`COUNT(*)` llega como texto.** `pg` no convierte bigint y el proyecto no le puso parser,
  así que `stats.leagues` es `"99"` y `league_count` es `"1"`. Por eso decía "1 ligas".
- **`last30Days` trae solo los días con visitas.** Pintados tal cual, cinco días sueltos de
  un mes salían pegados y parecían cinco días seguidos. `fillDays` arma los 30 con cero en
  los demás.
- **Las gráficas se dibujan en píxeles reales**, midiendo su contenedor. La anterior escalaba
  el texto con un `viewBox` y en un teléfono las etiquetas bajaban a menos de 5 px.

### Lo que no se ve

Las reglas puras están en `utils/adminPanel.js`, con sus pruebas; las de Notificaciones, en
`utils/adminNotifications.js`. Cada sección es un archivo en `components/admin/`, y su CSS
(`admin.css`) se carga con el panel: quien entra a ver un calendario no lo descarga.
`styles.css` bajó 274 líneas en vez de crecer.

### Notificaciones: todo lo que la app avisa

Pedida por Alfredo el 2026-11-09: *"una sección para que yo vea todos los tipos de
notificaciones que existen, no es para que me lleguen notificaciones sino para ver qué
notificaciones tiene el programa … así evito repetir o crear notificaciones redundantes"*. No
es una bandeja: es el **catálogo** de lo que la app le avisa a alguien —qué dice cada aviso,
cuándo sale, a quién le llega y cuántos han salido—, para que antes de crear uno se vea si ya
hay otro que lo diga.

Al 2026-12-29 son **33**: 23 que se guardan como fila en `notifications` (22 que le llegan a
una liga o a un equipo, y el mensaje de CFBAMX a una persona), 8 que se calculan al abrir la
bandeja (los de lo que sigues y los de tus predicciones; cuatro tienen además su versión de
push, en pausa) y 2 correos con un código.

**La forma es la de las demás secciones.** El marcador cuenta avisos —no envíos— y filtra por
a quién le llegan: al aficionado, a la liga, al equipo o por correo. El de un miembro nuevo y el
de la invitación de una liga le llegan a la liga o al equipo y cuentan en las dos celdas, así
que suman más que "Todos". Abajo,
una tabla agrupada por tema —los partidos que sigues, predicciones, marcadores por capturar,
cobranza, cuotas del club, la liga en CFBAMX, quién entra y quién transmite, los mensajes de
CFBAMX, los correos—, con
una línea que dice a quién le llegan los de ese tema. Cada renglón trae el nombre y el ícono
del aviso como salen en la bandeja, su título de muestra, cuándo sale, a quién le llega y
quién de adentro lo ve, y cuántos salieron en los últimos 30 días. La búsqueda mira el nombre,
el texto, cuándo sale y las reglas: "pago" encuentra también "Cargo vencido", que dice
"regulariza tu pago" sin decirlo en el nombre.

**"Ver" enseña el aviso como le llega a quien lo recibe**: con la misma tarjeta de "Mis
notificaciones" y datos de muestra, y el correo como lo manda `utils/email.js`. Para eso la
tarjeta salió de la página de la bandeja a `components/NotificationCard.jsx`; con la bandeja
de antes y la de ahora pintando los mismos 14 avisos de todos los tipos y estados, el HTML
sale idéntico. Debajo va lo que hay que saber antes de crear otro aviso parecido: las reglas
que ya evitan que se repita ("si también predijo el partido, no sale: lo dice «Tu
predicción»"), los otros textos del mismo tipo, su versión de push, y su tipo y su archivo.
Es lo único que hace un renglón: no hay menú `⋯`, porque en el catálogo no hay nada que
decidir.

**No hay columna de canal.** 31 de los 33 salen por la bandeja: la columna repetía
"Bandeja" en cada renglón y le quitaba ancho al nombre, que a 1280 px salía cortado. Debajo
del nombre se dice solo el canal que no es la bandeja, con su estado en ese servidor: "Push en
pausa", en gris, porque se apagó a propósito, o "Correo apagado", en rojo, porque es un hueco
(PD-38). El nombre baja de renglón antes que cortarse. Y una columna que se esconde con
`display: none` en esta tabla no libera su lugar: los renglones de tema ocupan todas
(`colSpan`), y la escondida se quedaba con su ancho.

#### De dónde sale cada cosa

Lo que se escribe a mano es lo que el código no puede decir solo: el tema, cuándo sale dicho
en palabras, las reglas contra repetidos y una muestra. Lo demás se lee de donde ya vive, para
que la pantalla no pueda decir otra cosa que la app:

| Lo que enseña | De dónde sale |
|-|-|
| La lista, cuándo sale, las reglas, las muestras | `utils/catalogoDeAvisos.js` (backend), por `GET /api/admin/notifications` |
| Nombre, ícono y botón de cada aviso | `TYPE_META`, el de la bandeja; se movió a `utils/misNotificaciones.js` para compartirlo |
| El texto de un aviso calculado | Las funciones de la bandeja (`textoDeSeguimiento`, `textoDePrediccion`), con los datos de muestra |
| Quién lo ve dentro de una liga o un equipo | `PERMISO_POR_AVISO` y `utils/orgRoles.js`: el mismo cálculo de la bandeja |
| Cuántos salieron | `notifications`, al abrir el panel. Un correo, por sus códigos (`email_verification_codes`, `password_reset_codes`): cada código es un correo |
| A cuántos les puede llegar uno calculado | Quien sigue algo con esa casilla marcada; quien votó en un calendario con partidos de los últimos 60 días, que son los que repasa la bandeja |
| Si el push y el correo están encendidos | Los interruptores del backend: `PUSH_NOTIFICATIONS` y `emailAvailable()` |

**Un aviso calculado no se cuenta, porque no se guarda.** "Próximo" o "Acertaste" no son
filas: se arman cada vez que alguien abre su bandeja. Su renglón dice "Al leer" y a cuántas
personas les puede llegar hoy.

**Un tipo guardado que el catálogo no conoce sale arriba, en amarillo**, con cuántos hay. Es la
red de los datos: si un aviso se manda sin pasar por el catálogo, o uno viejo dejó filas,
aparece ahí. En `desarrollo-local`, al construirlo, no había ninguno: los 14 tipos guardados
que tiene la base están en el catálogo.

#### La prueba que lo mantiene al día

Un catálogo escrito a mano se queda viejo en silencio, y una lista a la que le falta un aviso
es peor que no tenerla, porque se usa para decidir que no existe.
`tests/unit/catalogoDeAvisos.test.mjs` (backend) lee el código, como la de los signos de
interrogación, y corre en el CI:

- **Cada tipo que el backend escribe en `notifications` está en el catálogo, y cada tipo
  guardado del catálogo se escribe en algún lado.** El tipo se busca en la columna `type` de
  cada `INSERT INTO notifications`, en el argumento del `.run()` que le toca, o en cada llamada
  a la función que lo envuelve (`notifyTeam(…, 'billing_overdue', …)`). Un tipo que llegue en
  una variable hace fallar la prueba: no se podría comprobar.
- Los calculados son exactamente los que arma `utils/bandeja.js`, y los correos, las funciones
  `send…Email` de `utils/email.js`.
- Los guardados de una organización son exactamente los de `PERMISO_POR_AVISO`, y cada aviso de
  la bandeja tiene su `TYPE_META`. Antes nada pedía lo segundo: uno sin él salía en la bandeja
  como "📢 Aviso". El mensaje de CFBAMX a una persona es el único guardado que no pasa por un
  permiso, y lo escribe un script: por eso la prueba lee también `backend/scripts/`.
- **Los textos siguen en su archivo.** Cada entrada dice en qué archivo vive y qué pedazos de su
  texto —y de su cadencia: "cada 3 días, hasta 4 veces"— tienen que aparecer ahí. Si alguien
  cambia "Cargo vencido 🔴" en el código, la prueba pide cambiarlo también en el catálogo.

Lleva control: cambiar el tipo de una entrada la hace fallar con el archivo y la línea donde se
escribe (`broadcasts.js:215`), y cambiar un texto, con el pedazo que ya no está. Del lado del
frontend, `tests/unit/adminNotifications.test.mjs` arma el catálogo real del backend —es puro y
vive en el mismo repositorio— y comprueba que los 33 se lean completos con las funciones de la
bandeja, sin un "undefined": si el backend cambia el nombre de un dato de muestra, sale ahí.

Por eso **un aviso nuevo se agrega al catálogo en el mismo commit**, o el CI no pasa.

#### Lo que no entra

- **Los mensajes que la app deja escritos para WhatsApp**: el recordatorio de una cuota al
  tutor, la invitación con su link, "Pedir por WhatsApp" a una tienda. Los manda una persona
  desde su teléfono, no la app.
- **Las respuestas del bot de WhatsApp de una tienda.** Contestan a quien escribió; no avisan
  de nada.

#### Lo que dejó a la vista

- ~~**Cancelar un cargo llega con la etiqueta "Pago registrado"**~~: el mismo tipo servía
  para registrar un pago, cancelar un cargo y confirmar un pago reportado. Desde el
  2026-12-06 cancelar un cargo tiene su tipo, `billing_charge_voided` ("Cargo cancelado"),
  y el catálogo pasó a 31 (PD-47, ver "Recordatorios" en Cobranza).
- **El push de "Marcador final" sale con el primer marcador completo**, aunque sea el parcial
  del primer cuarto: lo que la bandeja corrigió el 2026-09-27 con `gradable_at`. Se sumó a la
  lista de PD-02, para cuando el push se encienda.
- **A un medio o una tienda no le llega nada**: ni que la publicaron o verificaron, ni quién
  aceptó una invitación a su equipo de trabajo. De una organización, la bandeja solo recibe
  avisos de ligas y equipos; ya estaba en "Siguiente alcance" de `docs/PENDIENTES.md`.

### Fuera de esta versión

- **Contar los avisos calculados.** No se guardan: contarlos sería armar la bandeja de cada
  persona. Si algún día hace falta, se guarda el conteo al abrir la bandeja, no el aviso.
- **Ordenar una tabla por columna.** Hoy conserva el orden del backend, con lo pendiente
  arriba, y la búsqueda alcanza para encontrar una fila.
- **Elegir el rango de las gráficas.** Sería un filtro de una fila arriba del tablero, y el
  backend solo manda 30 días.
- **Juntar los estados mal capturados.** "CIUDAD DE MEXICO" y "CIUDAD DE MÉXICO" salen como
  dos filas en Ligas por estado: el campo es texto libre y el ranking lo cuenta como viene.

## El panel de una liga

`/panel/liga/:id/estructura` es donde una liga arma su temporada y la lleva: torneos,
categorías, ramas, calendario, equipos, sedes, staff, cobranza y su perfil. Las ligas públicas
las captura Alfredo desde aquí. **Rehecho el 2026-11-07**, cuando pidió que se viera más
profesional. Lo que había funcionaba, pero era una sola página dentro de la tarjeta negra: el
encabezado decía "Liga" en grande y el nombre en chiquito, el aviso de "Tu liga es pública"
usaba el estilo de un error, y Equipos (33), Sedes (33) y el torneo colgaban del mismo acordeón
verde. Abierto, ONEFA eran 210 renglones, cada uno con cuatro a siete botones.

### Las piezas del Panel Admin, con la liga adentro

No se inventó ninguna pieza: es el Panel Admin (ver "Panel Admin") con la liga adentro, que es
la forma que Alfredo ya aprobó para una herramienta. La barra lateral en verde noche lleva
arriba la liga —su escudo, su nombre, con qué rol entraste y si está en el sitio— y abajo sus
secciones. El trabajo va en el lienzo negro, con el marcador arriba. Las piezas viven en
`components/admin/` (`AdminKit.jsx`, `admin.css`) y lo que es solo de la liga en
`components/league/` (`league.css`). La barra y la piel de Staff (`.lws`) las usa también
el panel de una tienda (ver "El panel de una tienda"): quien toque esas reglas, que lo vea
en los dos.

| Sección | Marcador | Trabajo |
|-|-|-|
| Resumen | Jugados, por jugar, equipos, sedes, si está en el sitio | Lo que te toca; en vivo y próximos; últimos resultados |
| Torneos | Torneos, categorías, ramas, partidos | Torneo → categoría → rama; cada rama dice cómo va su temporada |
| Una rama | Partidos, por jugar, en vivo, jugados, por capturar, borradores | Calendario · Equipos · Conferencias y grupos |
| Equipos | Equipos, se administran solos, sin entregar, de otra liga, sin inscribir | Las invitaciones sin contestar, y la tabla con búsqueda y páginas |
| Sedes | Sedes, con partidos, sin partidos | Tabla con búsqueda y páginas |
| Cobranza | Por cobrar, vencido, al corriente | La de siempre (ver "Cobranza") |
| Staff | — | Quién tiene acceso, ya abierto |
| Perfil | En el sitio, verificación, zona horaria | Quién la ve, y lo que publica |

Las celdas de una rama, de Equipos y de Sedes filtran la tabla de abajo, como en /admin, y el
filtro vive en la dirección (`?filtro=`). Cobranza conserva su ruta
(`/panel/liga/:id/cobranza`), que viaja en los avisos de la bandeja; lo que cambió es que
ahora la envuelve el mismo panel. Las demás van en `?seccion=` por la misma razón que en
/admin: una ruta por sección desmontaría la página, y con ella el árbol de la liga.

Cada sección existe solo para quien tiene su permiso (`LEAGUE_SECTIONS`). El tesorero de liga
ve Resumen y Cobranza; el visor, el Resumen que le dice que lo suyo está en la página de cada
partido. Pedir a mano una sección que no le toca lo deja en el Resumen.

### "Por capturar": lo que le toca a la liga

Un partido está por capturar si ya terminó —a mano, o por el estado automático de su
categoría— y no tiene marcador, o si ya debió terminar (su hora, más la ventana de su
categoría, más una hora) y nadie lo cerró. Es la misma cuenta del aviso "Falta capturar un
marcador" (`NOMINAL_END` en `routes/notifications.js`), para que el panel y la bandeja digan
lo mismo. Un borrador no cuenta, porque no está publicado. Uno que tiene marcador pero que
nadie dio por final sale como "Falta cerrarlo": en una categoría sin estado automático se
queda así para siempre, y el calendario lo sigue enseñando como programado.

Se resuelve al leer (`matchState` en `utils/leaguePanel.js`, con sus pruebas): no se guarda
nada. Eso, los borradores y los equipos sin conferencia en una rama que sí se divide son "Lo
que te toca" del Resumen. Cada renglón lleva a su rama ya filtrada, y el total es el número
amarillo de "Torneos" en la barra. No pinta a nadie ni decide nada (regla 10): cuenta lo que
falta capturar. Desde el 2026-12-29 ahí sale también la invitación de otra liga a un equipo que
todavía no entregas: lleva a Equipos, y su número amarillo es el de esa sección (ver "Un equipo
vive en varias ligas").

### Una rama se abre en su propia vista

`?seccion=torneos&rama=17`. Torneos ya no enseña los partidos: es la lista de torneos,
categorías y ramas, y cada rama dice cuántos equipos y partidos tiene, cuántos van jugados
(una barra verde) y lo que le falta. Al abrirla:

- **Calendario**, por jornada y en el orden del calendario público (`ordenarCalendario` y
  `groupByJornada`). Los dos equipos van uno sobre otro, con su escudo y el marcador a la
  derecha, como en cualquier tabla de resultados; el que perdió va apagado. Buscar "jornada 3"
  o "J3" trae esa jornada: buscando palabra por palabra,
  el 3 encontraba la sede "23 de Octubre" y metía partidos de la jornada 2. Con un lienzo de
  980 px o menos la columna Sede **se pliega a cero, no se esconde** (`league.css`): con
  `display: none` la tabla perdía una columna, el encabezado de cada jornada seguía abarcando
  cinco, y esa columna fantasma se comía el ancho. A 1024 px el partido quedaba en 163 px de
  715; ahora mide 325, y de 1440 a 800 px las celdas suman lo que mide la tabla. En el
  teléfono, donde cada partido es una ficha, no cambió nada. Salió el 2026-11-08 al probar el
  panel de un medio, que había copiado la regla.
- **Equipos**, agrupados por su conferencia, con los que no tienen hasta abajo y en amarillo.
  Inscribir uno de la liga se hace aquí.
- **Conferencias y grupos**, con cuántos equipos tiene cada una.

Apretar una celda del marcador desde Equipos regresa al calendario: lo que cuentan las celdas
son partidos.

### Una fila, un botón

Como en /admin: cada renglón lleva su acción de todos los días a la vista (Editar, Roster) y
lo demás en "⋯", con lo que no se deshace al final y en rojo. Las reglas de antes se quedan: a
un equipo que ya se administra solo no se le ofrece cancelar la entrega ni eliminarlo (el
backend lo rechaza), y lo que el Excel dejó en "Sin clasificar" no se renombra ni se borra a
mano. Desde el 2026-12-29 tampoco se le ofrece "Editar", porque su perfil es suyo, ni a uno que
administra otra liga: de los dos solo queda "Sacar de la liga".

### Las ventanas no cambiaron

Lo que hace cada ventana —crear, editar y borrar en cualquier nivel— es lo mismo de antes:
salieron tal cual a `components/league/LeagueModals.jsx` y mandan las mismas peticiones.
Sobre el lienzo se ven oscuras. Además de la piel de `admin.css`, que solo alcanza a los
campos dentro de un `.field`, `league.css` reasigna dentro de ellas los tokens verdes
(`--card`, `--field`…): Competencia pinta sus campos con `var(--card)`, y quedaban verdes
sobre el negro. Lo que promete "así se ve en público" (la portada de pasto de una sede, el
color de un equipo) usa otros tokens y no cambió.

### Lo que cambió de lugar

- La barra de logos de "Mi panel" ya no va arriba: la barra lateral lleva "← Mi panel".
- "Quién tiene acceso" es la sección Staff, ya abierta (`OrgAdminsPanel`, con
  `siempreAbierto`).
- "Tu liga es pública" y sus botones están en Perfil, junto con "Editar perfil" (antes "Editar
  liga") y "Ver mi página". Si está en el sitio también se lee en la barra y en el Resumen.
- "Expandir todo", "Colapsar todo" y el buscador del árbol se fueron: cada tabla busca en lo
  suyo. Lo que la página guardaba en `localStorage` (`lifa:tree-expanded:<id>`) ya no se lee.

### Fuera de esta versión

- **Buscar en toda la liga a la vez.** Hoy cada tabla busca en lo suyo, y casi todas las ligas
  tienen una o dos ramas.
- **El panel de un equipo** (`TeamWorkspace`) sigue con su encabezado y sus pestañas. Llevarle
  estas piezas se ve con Alfredo antes.
- **Que el aviso de una solicitud rechazada lleve a Perfil.** Lleva al Resumen
  (`/panel/liga/:id/estructura`, en `routes/admin.js`), y Perfil está a un clic.

## Mi panel

`/panel` es la puerta de una cuenta: las ligas, equipos y organizaciones que administras, y lo
que sigues como aficionado. Lo abre todo el que tiene sesión, y la mayoría de las cuentas no
administra nada: entra a ver sus partidos y sus aciertos. **Rehecho el 2026-11-08**, cuando
Alfredo pidió que se viera más profesional. Lo que había funcionaba, pero eran dos bloques
sueltos dentro de la tarjeta negra: una cuadrícula de logos de 72 px sin nombre, tres botones
"Registrar…" con el mismo peso que todo lo demás, y "Mi cartelera" con el % de aciertos metido
debajo del título y todos los partidos pasados, uno tras otro.

### Las piezas del Panel Admin, sin barra lateral

No se inventó ninguna pieza: es la banda en verde noche con el marcador y el lienzo negro
abajo, como en "Panel Admin" y "El panel de una liga". No lleva barra lateral porque Mi panel
no tiene secciones, y una barra con un solo renglón sería adorno. Sin ella, la banda y el
lienzo se centran en el ancho máximo del Panel Admin (`.adm.is-solo`): pegados a la izquierda,
una pantalla ancha quedaba con un hueco del lado derecho. Al entrar a una liga, su barra
lateral ya trae "← Mi panel" de regreso.

| Pieza | Qué dice |
|-|-|
| Banda | "Hola", con tu nombre |
| Marcador | Organizaciones (cuántas de cada tipo), Por jugar (en tu cartelera, y cuándo sigue el próximo), Aciertos (el % y cuántos de cuántos calificados), Por calificar |
| Tus organizaciones | Una ficha por liga, equipo u organización, y "+ Registrar" |
| Mi cartelera | Próximos y Pasados, con la tarjeta del calendario |

### Los aciertos van en el marcador

Antes eran una tarjeta debajo del título de "Mi cartelera", y parecía suelta. Son una cifra de
tu cuenta, igual que cuántas organizaciones tienes, y el marcador es donde se leen esas cifras.

Las celdas no se esconden: quien nunca ha votado ve "Aciertos —" con "Todavía no votas" debajo.
La tarjeta de antes desaparecía para no decir "0 de 0"; en el marcador, una celda vacía con su
razón se lee como lo que es, y el renglón no cambia de forma cuando llegan los datos. La única
que falta cuando no hay nada es "Organizaciones", que se sabe desde que abre la página: no
brinca.

### Tus organizaciones

- **Una ficha por cada una**: su escudo sobre una placa neutra, su nombre completo, qué es
  ("Liga", "Equipo · ONEFA", "Equipo independiente", "Medio de comunicación"…) y con qué rol
  entras. La ficha entera abre su panel. Antes era un logo de 72 px sin nombre: con dos escudos
  parecidos había que entrar para saber cuál era, y nada decía con qué rol.
- **Ligas, luego equipos, luego lo demás, y por abecedario dentro de cada grupo.** `/auth/me` no
  ordena ligas ni equipos, y salían como la base los regresara.
- **"+ Registrar" es un menú** con las tres opciones. Es el menú "⋯" del Panel Admin con un botón
  de texto (`RowMenu` con `trigger`), y sus opciones navegan dentro de la app (`to`).
- **Quien no administra nada no ve una sección vacía arriba de su cartelera.** La cartelera sube,
  y al final queda un recuadro punteado con las tres opciones a la vista: ahí no hay nada más que
  hacer, así que no hace falta esconderlas en un menú.

### Mi cartelera

- **Próximos y Pasados.** En Próximos va primero lo que se está jugando, luego lo que sigue
  por fecha, luego lo que no tiene fecha, y al final lo que ya debió terminar sin que nadie lo
  cerrara (la cuenta de `matchState`, la del panel de una liga). Antes iban solo por fecha, y
  un partido del jueves que nadie cerró —en una categoría sin estado automático se queda
  programado para siempre— salía arriba del que estaba en vivo; con seis por lista habría
  escondido a los que de verdad siguen. Los pasados, del más reciente al más viejo. Es la misma
  tarjeta del calendario (`MatchCard`), en tantas columnas como quepan.
- **Por qué está ahí va dentro de la tarjeta**, en un renglón al pie (`footer` de `MatchCard`): la
  liga, "Lo sigues" con "Dejar de seguir", o "Sigues a X". En un partido en vivo o ya jugado dice
  también "Votaste por X"; en uno por jugar no, porque el "¿Quién gana?" de la misma tarjeta ya lo
  dice. Antes eran etiquetas sueltas debajo, con emoji, y "Tu predicción: Local" obligaba a
  buscar quién era el local.
- **Seis por lista, y "Ver más" de doce en doce.** Quien votó la temporada de ONEFA trae más de
  120 partidos pasados, y se pintaban todos. Seis llenan una, dos o tres columnas sin huecos.
- **Mientras carga dice "Cargando…", y si falla lo dice en un renglón.** Antes no pintaba nada en
  los dos casos: con Render dormido (PD-03) eran 40 s de un panel sin cartelera y sin explicación.
- Si "Dejar de seguir" falla, el aviso sale en la tarjeta de ese partido, no arriba de la lista.

### Lo que no se ve

Las reglas puras —el orden de las fichas, las cifras del marcador, por qué está cada partido—
están en `utils/dashboard.js`, con sus pruebas. Las dos secciones viven en
`components/dashboard/`, y su CSS (`dashboard.css`) se carga con la página. `MiCartelera.jsx` y
`PredictionStats.jsx` se fueron, y con ellos sus estilos de `styles.css`. `OrgLogoBar` se queda:
la siguen usando el panel de un equipo y la pantalla de partidos de un torneo.

### Fuera de esta versión

- **Lo que te toca en cada organización** (partidos por capturar, pagos por confirmar), en su
  ficha. Pediría el árbol de cada liga al abrir el panel.
- **Si una liga es pública, en su ficha.** `/auth/me` no manda `is_public` de una liga, y esta
  versión no toca el backend.
- **El panel de un equipo** sigue con la barra de logos arriba (ver "El panel de una liga").

## El panel de una tienda

`/panel/tienda/:id` es donde una tienda lleva su inventario, su perfil y quién la
administra. **Rehecho el 2026-11-08**, cuando Alfredo pidió que se viera como un panel
profesional. Lo que había funcionaba, pero eran dos páginas sueltas sobre la cancha:
"Editar organización", un formulario largo con un botón "📦 Administrar inventario", e
"Inventario", con el formulario de alta siempre abierto arriba y los productos en
tarjetas con tres botones cada una ("Editar", "Desactivar", "Borrar") y un
`window.confirm` para borrar. Nada decía de un vistazo qué estaba agotado, qué salía en
la vitrina o qué le faltaba al perfil.

### El panel de una liga, con la tienda adentro

No se inventó ninguna pieza: es el panel de una liga (ver "El panel de una liga") con la
tienda adentro. La barra lateral en verde noche lleva su logo —sobre blanco, como en la
vitrina, porque el logo de una tienda suele ser un PNG pensado para fondo claro—, su
nombre, "Tienda · " con tu rol y si es pública; abajo, sus secciones. El trabajo va en el
lienzo negro, con el marcador arriba. Las piezas vienen de `components/admin/`, y la barra
y la piel de Staff de `components/league/` (la raíz lleva `.lws`); lo que es solo de la
tienda vive en `components/store/` (`store.css`, `.sws`).

| Sección | Marcador | Trabajo |
|-|-|-|
| Resumen | En venta, en tu vitrina, existencias, agotados, si está en el sitio | Lo que te toca; lo que se cambió al último; los primeros productos de tu vitrina y si lleva el botón de WhatsApp |
| Productos | Productos, en tu vitrina, ocultos, inactivos, agotados, sin foto | Tabla con búsqueda y páginas |
| Perfil | En el sitio, verificación, plan, botón de WhatsApp | Quién la ve, y lo que publica |
| Pedidos | Por preparar, listos o enviados, entregados, esperando pago, cancelados | Tabla, y la ventana de cada pedido con su siguiente paso. Solo con las compras prendidas en Panel Admin → Compras, o si ya tiene pedidos; ver "Compras en la vitrina" |
| Cobro y entrega | Lo que le falta para vender | Mercado Pago, domicilio, entregas, política de devoluciones y los partidos donde va a estar. Solo con las compras prendidas |
| Premios | Abiertos, en juego, entregados, canjeados | Revisar un código, y la tabla de sus premios por partido. Solo con los premios prendidos en Panel Admin → Premios; ver "Premios por acertar" |
| Staff | — | Quién tiene acceso, ya abierto |

Las celdas de Productos filtran la tabla, y el filtro vive en la dirección (`?filtro=`),
como en /admin. La sección va en `?seccion=` por la misma razón que en la liga: una ruta
por sección desmontaría la página en cada clic.

### Lo que le toca a la tienda

Dos cosas de un producto y una del perfil, en amarillo, cada una con su renglón en el
Resumen, que lleva a donde se arregla ya filtrado:

- **Agotado**: activo y con cero existencias registradas. La vitrina no enseña
  existencias, así que ahí un producto agotado se ve como cualquier otro. Sin existencias
  registradas no es agotado —hay tiendas que no llevan la cuenta— y la tabla dice "Sin
  registrar".
- **Sin foto, en la vitrina**: ahí sale un recuadro que dice "Sin foto". Uno oculto o
  inactivo no cuenta, porque su foto no la ve nadie.
- **Lo que le falta al perfil**: el logo, la descripción o alguna forma de contacto
  (teléfono, correo, sitio, una red o el botón de WhatsApp). La portada no: una vitrina sin
  portada se ve completa.

El número amarillo de "Productos" en la barra son los productos con algo que atender,
contados una vez aunque tengan las dos cosas. Se resuelve al leer (`utils/storePanel.js`,
con sus pruebas) y no se guarda nada. Como en la liga, no decide por la tienda: cuenta lo
que su vitrina enseña.

### Una fila, un botón

Cada producto lleva "Editar" a la vista y lo demás en "⋯": mostrarlo en la vitrina o
quitarlo, activarlo o desactivarlo, y borrarlo, al final y en rojo. Mostrar y desactivar
no piden confirmación porque se deshacen con el mismo menú, y mandan solo el campo que
cambia. Borrar pasa por `ConfirmDialog`, que nombra el producto y propone desactivarlo si
solo dejó de venderse por un tiempo. A un producto inactivo no se le ofrece la vitrina: no
sale en ningún lado. Lo inactivo va al final de la tabla.

El estado va en dos renglones —"Activo" o "Inactivo", y debajo "En tu vitrina" o "Fuera
de tu vitrina"— porque son dos preguntas distintas (`is_active` y `show_on_platform`, ver
"Inventario — dos listados, y por qué").

### La ventana de un producto enseña su tarjeta de la vitrina

Alta y edición son una ventana con el formulario y, al lado, la tarjeta del producto tal
como sale en la vitrina, con las mismas clases (`.storefront-product`): si la vitrina
cambia, la vista previa cambia con ella. Antes de guardar se ve el recorte de la foto, el
precio como lo escribe la vitrina ("$850", "Precio a consultar") y las tallas; si la
casilla está desmarcada o el producto está inactivo, lo dice en vez de prometer que va a
salir. En el teléfono la tarjeta baja al final, antes de los botones.

El formulario dice qué está mal antes de mandar: sin nombre, un precio negativo,
existencias con decimales. Vacío es NULL, como antes: sin precio la vitrina dice "Precio
a consultar", y sin existencias el panel dice "Sin registrar", que no es cero.

### El perfil

"Editar perfil" abre en una ventana el mismo formulario que tenía "Editar organización":
salió a `components/OrganizationProfileForm.jsx`, con los mismos campos y las mismas
validaciones; una clínica o una marca lo siguen viendo en su página, sobre la tarjeta negra,
y un medio, en la misma ventana de su panel (ver "El panel de un medio"). Sus etiquetas
perdieron los emojis, y el error sale junto al botón: en una ventana larga, arriba quedaba
fuera de la vista de quien acababa de apretar "Guardar".

Lo que la tienda no puede cambiar se dice sin botón: publicarla y verificarla lo decide
CFBAMX (ver "Organizaciones: publicar y verificar"), y el plan Pro y el número de WhatsApp
los carga CFBAMX desde /admin (ver "El bot"). La regla del botón "Consultar por WhatsApp"
—plan Pro vigente y número cargado— la decide el backend desde el 2026-11-08 y manda solo el
número, en `storefront_whatsapp` (ver "Lo que enseña su página"). `whatsappStatus` lo lee: la
vitrina para enseñar el botón, y el panel para decir por qué no sale, con el plan que solo le
llega a quien administra la tienda.

### Staff

Medio, tienda, clínica y marca tienen dueño y administrador desde el 2026-09-19 (ver "Los
roles"), con su permiso para repartir acceso, pero una tienda no tenía dónde usarlo:
`OrgAdminsPanel` vivía solo en el panel de una liga y en el de un equipo. Ahora una tienda
invita desde Staff, con la misma lista y las mismas invitaciones. El backend no cambió: las
rutas de invitaciones ya aceptaban cualquier tipo de organización.

### Lo que cambió de lugar

- La tienda de "Mi panel" y de la barra de logos abre `/panel/tienda/:id`. Un medio abre su
  panel (ver "El panel de un medio"); una clínica o una marca siguen abriendo su formulario.
- La vitrina le ofrece a quien la administra "Administrar tienda" en vez de "Editar
  organización", y su catálogo vacío lleva a Productos.
- `/panel/organizacion/:id/inventario` y el `?edit=1` de una tienda tuya llevan al panel,
  para que un link guardado no se rompa. `pages/ProductsPanel.jsx` se fue.
- La casilla se llama "Mostrar en mi vitrina de CFBAMX".

### Fuera de esta versión

- **Cambiar las existencias desde la tabla**, sin abrir la ventana. Es lo que más va a
  hacer una tienda el día que venda en serio; hoy son tres clics.
- **El panel de una clínica o una marca** sigue con su formulario. El de un medio se
  rehízo con estas piezas el mismo día (ver "El panel de un medio").
- **Las conversaciones del bot.** `bot_messages` guarda las de cada cliente, pero el bot no
  está conectado y antes hay que cubrirlas en el Aviso de Privacidad (ver "Dos cosas de
  `bot_messages`").

## El panel de un medio

`/panel/medio/:id` es donde un medio lleva lo que hace en CFBAMX: los partidos que
transmite, su ficha y quién lo administra. **Rehecho el 2026-11-08**, cuando Alfredo pidió
profesionalizar el panel de trabajo de los medios. Lo que había era el formulario de
"Editar organización" con un aviso arriba, y nada de lo que un medio hace aquí tenía lugar
en él: para saber en qué partidos estaba, ponerle el link a uno o quitarse, había que
encontrar cada partido en el calendario. Medido ese día en la API pública: ESPN Mx
transmitía 9 partidos de ONEFA (8 con link) y TERCER CUARTO 1, el último el 7 de noviembre.
`GET /broadcasts/organization/:id` existía "para su panel" desde que nacieron las
transmisiones, y ninguna pantalla lo leía.

### El panel de una tienda, con el medio adentro

No se inventó ninguna pieza: es el panel de una tienda (ver "El panel de una tienda") con
el medio adentro. La barra lateral en verde noche lleva su logo, su nombre, "Medio · " con
tu rol y si puede transmitir; abajo, sus secciones. Las piezas vienen de
`components/admin/`, la barra y la piel de Staff de `components/league/` (`.lws`), y un
partido se escribe como en el calendario de una rama, con los dos escudos uno sobre otro
(`LeagueMatchBits.jsx`). Lo que es solo del medio vive en `components/media/`
(`media.css`, `.mws`). Partidos pliega su columna Sede en un lienzo angosto igual que el
calendario de una rama (ver "El panel de una liga", Calendario): copió la regla vieja, y con
ella la columna fantasma.

| Sección | Marcador | Trabajo |
|-|-|-|
| Resumen | Próximas, sin link, transmitidas, si puede transmitir | Lo que te toca; tus próximas transmisiones; lo que se juega pronto y no transmites |
| Transmisiones | Transmisiones, próximas, en vivo, transmitidas, sin link | Tabla con búsqueda, en tramos |
| Partidos | Partidos, una celda por liga, los que ya transmites | Lo que se juega en las ligas públicas, por día, con "Transmitir" |
| Perfil | En el sitio, verificación, si puede transmitir | Quién lo ve, y lo que publica su ficha |
| Staff | — | Quién tiene acceso, ya abierto |

Las celdas de Transmisiones y de Partidos filtran la tabla, y el filtro vive en la
dirección (`?filtro=`), como en /admin. La sección va en `?seccion=` por la misma razón que
en la liga: una ruta por sección desmontaría la página en cada clic. Medio tiene dos roles,
dueño y administrador, y los dos ven las cinco; sumarse a un partido lo puede cualquiera de
los dos, como siempre (`isOrgMember`).

### Sumarse desde el panel

Hasta ese día un medio se sumaba a un partido solo desde la página del partido
(`MediaBroadcastControl`, "+ Transmitir como…"): el control se hizo para reusar la
navegación que ya existía en vez de construir una búsqueda. Alfredo eligió que también se
pueda desde el panel. La sección **Partidos** enseña lo que se juega y cada renglón lleva
"Transmitir"; la página del partido no cambió.

- **Lo que sale** (`GET /broadcasts/organization/:id/upcoming`): los partidos publicados de
  las ligas públicas, de hace 12 horas a 14 días adelante, que nadie dio por terminados. Al
  leer se quitan los que ya terminaron por el estado automático de su categoría o ya
  debieron terminar (`matchState`, la cuenta del panel de una liga). Dos semanas son dos
  fines de semana, que es lo que planea un medio.
- **Y los que no tienen fecha.** El día que se rehízo el panel, de lo que faltaba por jugar
  en las ligas públicas solo un partido tenía fecha: los cuartos y las semifinales de ONEFA
  se cargaron con fecha por definir. Sin ellos la sección habría enseñado un partido. Salen
  al final, en su propio tramo, y solo si su categoría tiene un partido con fecha en los
  últimos 60 días o por venir: uno sin fecha de una temporada que ya pasó no se va a jugar,
  y se quedaría ahí para siempre.
- **Por día**, en la zona de cada partido ("Sábado 15 de noviembre"), y las celdas del
  marcador filtran por liga: un medio suele cubrir una.
- **"Transmitir" abre una ventana** con el partido y el link, que es opcional. En uno donde
  ya estás, el renglón dice "Transmites" y lleva "Editar link". Es la misma petición que la
  página del partido (`POST /broadcasts`), así que el aviso a la liga sale igual, una sola
  vez.
- **Un medio que todavía no puede transmitir ve la sección igual**, con el botón apagado y la
  razón arriba: le falta que CFBAMX lo publique, que lo verifique, o las dos. Ver lo que se
  juega le sirve para planear, y esconderlo no le diría qué le falta.

### Lo que le toca al medio

Dos cosas, en amarillo, cada una con su renglón en el Resumen que lleva a donde se arregla:

- **Una transmisión por venir sin link.** Sin link, su logo en "También transmiten" abre su
  ficha en vez de su transmisión: quien llega al partido a verlo no encuentra dónde. Por eso
  "Sin link" cuenta solo lo que viene. A uno ya jugado se le puede poner la repetición, y la
  tabla dice que no tiene, pero ya no le urge a nadie.
- **Lo que le falta a su ficha**: el logo, la descripción o dónde seguirlo, que es una red o
  su sitio web. Un medio vive de que lo sigan en sus redes (ver "Lo que enseña su ficha"); el
  teléfono, el correo y la portada no cuentan para esto.

El número amarillo de "Transmisiones" en la barra son las que vienen sin link. Si puede
transmitir no va en amarillo: no es algo que el medio arregle desde aquí, lo decide CFBAMX.
Se dice en el marcador y en Perfil, sin botón. **Y mientras no pueda, lo que viene sin link
tampoco va en amarillo**: `POST /broadcasts` le contesta 403 también para cambiar un link, y
el amarillo le pediría algo que no está en su mano. Se cuenta igual, sin color, en la barra,
en el Resumen y en Transmisiones (`pendingLinks`). Todo se resuelve al leer
(`utils/mediaPanel.js`, con sus pruebas) y no se guarda nada.

### Una transmisión, un botón

Cada renglón de Transmisiones lleva "Editar link" a la vista y lo demás en "⋯": ver la
página del partido, abrir tu transmisión y, al final y en rojo, dejar de transmitir, que
pasa por `ConfirmDialog` y dice qué cambia: tu logo sale de "También transmiten". La tabla
va en tramos —en vivo, próximas y transmitidas—, y el link se lee por su plataforma
("YouTube", "Facebook") con `plataformaDe`, la de "Ver partido en…" de la página del
partido.

En un teléfono cada transmisión es una ficha de dos renglones: el partido a todo lo ancho y,
debajo, su fecha, su link y sus botones. Con la fecha a un lado del partido, los nombres se
cortaban en "BORREGOS TE…". En Partidos la hora sí va a un lado: ahí el día ya lo dice el
tramo, y la hora es corta. El renglón de dónde es el partido ("ONEFA · LIGA MAYOR 2026 ·
Jornada 5") se parte donde debe: el número va pegado a "Jornada" y cada punto a lo que lo
antecede, para que ninguno abra un renglón.

**Un medio que deja de poder transmitir**, porque CFBAMX lo ocultó o le quitó la
verificación, conserva sus transmisiones, pero su logo sale de "También transmiten" en cada
partido: la lectura pública pide las dos cosas (`puedeTransmitirSql`) y se resuelve al leer.
Transmisiones se lo dice arriba, con lo que le falta, y "Editar link" va apagado en cada
renglón, aquí y en Partidos, porque el backend ya no lo deja. Dejar de transmitir sí se
puede: para quitarse basta con administrar el medio (`DELETE /broadcasts/:id`). Todo vuelve
solo en cuanto lo publiquen y lo verifiquen.

El link se revisa antes de mandar con la misma regla del backend (una dirección que empiece
con `http://` o `https://`), y borrarlo en la ventana lo guarda vacío: el medio se queda en
el partido, sin link.

### Qué partidos ve el medio

- **Los de una liga privada, sí.** La página de un partido se abre por su link aunque su liga
  no esté publicada (ver "La vista previa de una liga sin publicar"), y "También transmiten"
  sale ahí también. Pero en Partidos solo salen las ligas públicas: a una privada no se llega
  buscando.
- **Un borrador, no.** Hasta el 2026-11-08 `POST /broadcasts` aceptaba el id de cualquier
  partido, también el de un borrador, que no se publica en ningún lado, y la lista del medio
  devolvía sus equipos y su fecha: un medio verificado podía leer por la API un calendario
  que la liga todavía no publica, y mandarle a la liga el aviso de un partido que nadie ve.
  Ninguna pantalla llegaba ahí, y en la API pública no había ninguna transmisión fuera de los
  partidos públicos (revisados los 711 ids que no salen en el sitemap). Ahora sumarse a un
  borrador contesta 404, como su página, y la lista se resuelve al leer (regla 4): un
  partido que vuelve a borrador sale del panel sin que se borre su fila, y vuelve si se
  publica.

### Lo que cambió de lugar

- "Mi panel", la barra de logos y la página de un medio que administras llevan a
  `/panel/medio/:id`, también con el `?edit=1` de antes, para que un link guardado no se
  rompa. Una clínica o una marca siguen con su formulario.
- "Ver como público" está en Perfil y abre la ficha encima (`OrganizationInfoPanel`), con lo
  ya guardado. "Editar perfil" abre en una ventana el mismo formulario
  (`OrganizationProfileForm`).
- Lo que el aviso de un medio decía arriba del formulario —si es público y que para
  transmitir tiene que estar publicado y verificado— lo dicen ahora el marcador y Perfil, con
  lo que le falta.

### Fuera de esta versión

- **Más de 14 días adelante, o buscar un partido en todas las ligas.** Para uno más lejano
  sigue estando su página.
- **Cuánta gente abrió el link.** No se mide: el link sale de CFBAMX directo a la plataforma.
- **Pedir que lo publiquen o lo verifiquen desde el panel.** Falta dónde avisarle de vuelta
  (ver "Organizaciones: publicar y verificar", Fuera de esta versión).
- **El panel de una clínica o una marca** sigue con su formulario.

## Seguridad — decisiones ya tomadas

- **CORS con whitelist**: solo los orígenes listados en `ALLOWED_ORIGINS` pueden llamar a la API desde un navegador. En local, `localhost:5173` siempre está permitido.
- **JWT_SECRET obligatorio**: el servidor no arranca si falta esta variable (antes tenía un valor por defecto inseguro escrito en el código — ya no).
- **Rate limiting en login/registro**: máximo 20 intentos cada 15 minutos por IP (`middleware/rateLimit.js`), para frenar fuerza bruta de contraseñas. Lo comparten los dos pasos de recuperar la contraseña (ver abajo).
- **`xlsx` (SheetJS) instalado desde `cdn.sheetjs.com`, no desde el registro de npm — en backend y frontend**: la versión publicada en npm tiene una vulnerabilidad alta (prototype pollution / ReDoS) sin parche ahí; SheetJS solo publica la versión corregida en su propio CDN. Se usa exactamente igual (mismo nombre, misma API) — solo cambia de dónde se instala.
- El backend corre detrás del proxy de Render, por eso `server.js` tiene `app.set('trust proxy', 1)` — necesario para que el rate limiting identifique bien la IP de cada visitante.
- **Candado (advisory lock) en las migraciones de `db.js`**: si algún día corren varias instancias del servidor a la vez, la segunda espera a que la primera termine de migrar el esquema, en vez de correr las mismas instrucciones al mismo tiempo.
- **`npm run dev` no arranca contra producción (2026-09-19)**: la regla 1 de `CLAUDE.md` dejó de ser un párrafo y es un candado en `config/db.js`. Tres cosas que vale la pena saber antes de tocarlo:
  - **Se dispara por evidencia positiva de arranque local** (`npm_lifecycle_event === 'dev'` o `NODE_ENV=development` a mano), nunca por *ausencia* de `NODE_ENV`. Render corre `npm start` y no hay `render.yaml` en el repo que garantice que define `NODE_ENV`; un candado que se disparara "cuando no dice production" tumbaría la API real el día que Render cambiara ese default.
  - **El host de producción no está en el código** porque el repositorio es público: sale de `PROD_DATABASE_HOST`, que vive en el `.env`. Sin esa variable no hay candado, y el backend lo avisa fuerte en cada arranque en vez de callarse.
  - **La salida de emergencia es `ALLOW_PROD_DB` con la fecha de hoy**, no un `1`: `$env:ALLOW_PROD_DB="2026-09-19"; npm run dev`. Un `1` olvidado en el `.env` dejaría el candado muerto para siempre; una fecha caduca sola.

  **Lo que no cubre, a propósito**: `npm start` en local y los scripts de `backend/scripts/`, que usan `pg` directo por la regla 3 y simulan por default. Cubre el accidente real, que es `npm run dev` — y de paso el de la regla 2, porque un segundo backend contra producción ahora muere antes de correr `initSchema()`.

### Recuperar la contraseña (decidido y construido el 2026-10-17)

Hasta ese día no existía. Un admin de liga que se registró con correo y
contraseña y la olvidaba **se quedaba fuera**, y con él su organización, porque
tampoco había rescate de un equipo (`PD-13`, que se cerró el 2026-11-26 con "Sin
link: el Panel Admin agrega a una cuenta que ya existe"). Era el `PD-04`, y no estaba anotado
en ninguna lista hasta la revisión del 2026-09-23.

**Un código de 6 dígitos por correo, no un link.** Lo decidió Alfredo. El
código se teclea en el mismo aparato donde está la app aunque el correo se abra
en otro, y en el celular un link abre el navegador, no la app instalada. Además
reusa lo que ya había: Resend, el remitente y la forma de la verificación de
correo. Por eso vive **dentro** de la tarjeta de "Iniciar sesión" y del modal de
login —el que abre el concurso de predicciones—, igual que la verificación, y
no en una ruta aparte: quien se atoró votando no pierde la pantalla en la que
estaba.

| Candado | Valor |
|-|-|
| Vigencia de un código | 10 minutos, igual que la verificación |
| Intentos | 5 por código, y solo cuenta el más reciente |
| Códigos por cuenta | 5 por hora |
| Por IP | El limitador de `/auth`: 20 cada 15 minutos |

Por qué un tope por cuenta si ya hay uno por IP: un código adivinado no es un
correo confirmado, es **la cuenta entera**. Con 5 códigos por hora y 5 intentos
cada uno, quien no tiene el correo atina 25 veces de un millón por hora, venga
de las IP que venga. Y de paso nadie puede usar el formulario para llenarle el
buzón a otra persona. El intento se **gasta antes de comparar**, en la misma
sentencia que revisa vigencia y tope (`UPDATE … WHERE attempts < 5 RETURNING`):
veinte peticiones al mismo tiempo no consiguen veinte comparaciones.

El código sale de `crypto.randomInt`. El de la verificación salía de
`Math.random()`, que no sirve para secretos, y se cambió de paso porque es la
misma función. También de paso, el nombre del saludo de los dos correos ahora
se escapa: lo escribe quien se registra, cualquiera puede registrarse con el
correo de otra persona, y sin escapar un `<a href=…>` llegaba como link a una
bandeja ajena, firmado por CFBAMX.

**La respuesta es la misma exista o no la cuenta**, por higiene y no como
promesa: `/register` ya dice con un 409 si un correo está registrado, así que
esconderlo aquí no protegería nada. Lo que sí cambia la respuesta es que **sin
Resend configurado contesta 503**, por la misma razón que la verificación no
muestra su pantalla: no se le pide a nadie un código que no le puede llegar.

**Al cambiarla**, en una sola sentencia (regla de las transacciones de
`CLAUDE.md`):

- Se guarda la contraseña nueva (mínimo 6 caracteres, igual que el registro) y
  `users.password_changed_at`.
- El correo queda verificado: el código probó lo mismo que la verificación.
- Se borran los códigos pendientes, de recuperación y de verificación.
- La persona entra directo, con un token nuevo.

Una cuenta que se creó con Google también puede ponerse contraseña por aquí.
El código prueba que el correo es suyo, que es lo mismo que prueba Google, y
así no hace falta un camino aparte.

**Las sesiones abiertas se cierran todas**, también por decisión de Alfredo. Es
lo que protege el caso en que alguien cambió la contraseña porque otra persona
entró a su cuenta. El token sigue durando 7 días y sigue sin guardarse en
ningún lado. Lo que cambió es que `authRequired` y `optionalAuth` rechazan el
que se firmó **antes** de `password_changed_at` (401, *"Tu contraseña cambió"*),
y el frontend ya cerraba la sesión cuando `/auth/me` contesta que el token no
sirve —no cuando no hay señal—. Las dos rutas de `notifications.js` que
verificaban el JWT a mano ahora usan `optionalAuth`, para que no quede una
puerta lateral que acepte un token revocado.

Tres detalles que parecen menores y no lo son:

- **Se compara al segundo.** El `iat` del JWT viene en segundos, y el token
  nuevo se firma en el mismo segundo del cambio: comparado al milisegundo, el
  token recién entregado nacería revocado.
- **La hora del cambio la pone el reloj del servidor, no `NOW()` de la base.**
  Es el mismo reloj que firma los tokens. El de la PC de desarrollo va ~3 s
  detrás de Neon, y mezclar los dos relojes produciría el mismo error de
  arriba por otra causa. (La vigencia del código, en cambio, vive entera en el
  reloj de la base: se escribe y se compara con `NOW()`.)
- **Cuesta una consulta por petición con sesión**, y por eso va con una caché
  en memoria de 60 s que el propio cambio de contraseña actualiza. Con una sola
  instancia, que es lo que corre hoy en Render, la revocación es inmediata. Con
  varias, la instancia que no hizo el cambio puede aceptar el token viejo hasta
  un minuto.

**Las capturas sin señal no se pierden.** La cola (`offlineOutbox.js`) nunca
borra lo que no pudo subir y lee el token al momento de reintentar, así que lo
que se capturó con la sesión vieja se sube en cuanto la persona vuelve a entrar.

Endpoints, los dos sin sesión y con `authLimiter`:

| Método | Ruta | Cuerpo | Responde |
|-|-|-|-|
| `POST` | `/auth/password-reset/request` | `{ email }` | `{ ok: true }` siempre; 503 sin Resend |
| `POST` | `/auth/password-reset/confirm` | `{ email, code, password }` | Lo mismo que `/login` |

Para las pruebas, `EMAIL_TRANSPORT=log` hace que el backend crea que puede
mandar correos sin mandar ninguno: anota en la consola a quién iba, sin el
código, y la suite lo lee de la base. Es solo para el backend de pruebas del
4100; en Render no se define.

**En producción está apagado** desde que se desplegó, el 2026-10-17
(`ff73a8b`): Render no tiene Resend configurado y la ruta contesta 503, aunque
hasta ese día los documentos decían que sí. La pantalla lo dice tal cual en
vez de pedir un código que no llega. Lo que falta es configuración, no código:
`PD-38`.

### Vulnerabilidades de `npm audit` — evaluadas y aceptadas conscientemente

Lo que sigue apareciendo en `npm audit` y solo se quita con un cambio mayor. No es que se nos olvidó: se revisó aviso por aviso, la última vez el 2026-12-02 al cerrar `PD-20`, y no aplica a como está construido este proyecto hoy. Lo que sí aplica tiene su pendiente.

- **`esbuild`/`vite`** (`GHSA-67mh-4wv8-2f99` y ocho más de `vite` y `launch-editor`: archivos fuera de `server.fs.allow`, rutas alternas de Windows, abrir el editor): todas son del **servidor de desarrollo**, el de `npm run dev` y `vite preview`, que escucha solo en `localhost` porque `vite.config.js` no le pone `host`. Producción es la compilación estática en Vercel y no lleva nada de eso. Arreglarlas pide saltar de `vite@5` a una mayor.
- **`react-router`**, tres que no nos alcanzan:
  - `GHSA-337j-9hxr-rhxg` (inyección al hidratar en el servidor) y `GHSA-7m2v-44vx-v55w` (redirección abierta en `redirect()`): son del modo "Data/Framework" o del render en el servidor. Este proyecto usa `<BrowserRouter>` (modo declarativo, en `main.jsx`) y no llama `createBrowserRouter` ni `redirect()`.
  - `GHSA-wrjc-x8rr-h8h6` (redirección abierta con una diagonal invertida en `<Link>` y `useNavigate`): esta sí es del modo declarativo —hasta el 2026-12-02 este párrafo decía que no—, pero pide navegar a una ruta que escribió quien ataca. El único destino que no está escrito en el código es `location.state.from`, que ponen `ProtectedRoute`, la compra y la página de un pedido con `location.pathname`, y el navegador convierte la diagonal invertida de una URL en diagonal normal antes de que la app la vea.
- **`react-router`, el que sí nos alcanza**: `GHSA-x8j4-g9rr-8j87`, un ReDoS al decidir qué pantalla abrir. No tiene parche en 6.x; es `PD-52`, con lo que se midió.
- **`uuid`**, vía `exceljs` y `gaxios` (`GHSA-w5hq-g745-h8pq`): falla cuando se le pasa un `buf` a `v3`, `v5` o `v6`, y los dos solo llaman `v4()` sin `buf`; el código propio no usa `uuid`. El arreglo que propone npm es *bajar* a `exceljs@3.4.0`, que no es un arreglo.

## Limitaciones aceptadas

Decisiones que dejan algo sin resolver **a propósito**, con su razón. No son
pendientes: esos viven en `docs/PENDIENTES.md`. Los cuatro que antes se
anotaban aquí se mudaron allá: Render y Neon gratuitos (`PD-03`), invitaciones
que no caducan (`PD-08`, cerrado el 2026-09-23), el secreto de Cloudinary
(`PD-21`) y los archivos que
concentran demasiado (`PD-28`, cerrado el 2026-12-31).

- No hay ninguna capa de caché todavía; cada visita al calendario consulta Postgres directo.
- El pool de conexiones de Postgres (`config/db.js`) ya no usa los valores de
  fábrica de `pg`: `max` 10 (configurable con `PG_POOL_MAX`),
  `connectionTimeoutMillis` 10s — el default era esperar para siempre, que con
  Neon durmiéndose dejaba peticiones colgadas sin respuesta — e
  `idleTimeoutMillis` 30s. Se le agregó también un manejador `pool.on('error')`
  que faltaba: un error en una conexión **ociosa** (justo lo que pasa cuando
  Neon corta del otro lado al dormirse) se emitía sin escucha y eso tiraba el
  proceso entero de Node.
- JWT guardado en `localStorage` (no en cookie `httpOnly`): trade-off aceptado por simplicidad de configuración entre dominios distintos (Vercel + Render).

## Roadmap — en construcción

El modelo de "varias organizaciones por cuenta" ya está en marcha (ver `docs/CHANGELOG.md`). Lo que falta para completarlo:

1. ~~Agregar los tipos Equipo independiente, Empresa/Marca y Medio de comunicación a "Registrar Organización"~~ — **hecho**: los cuatro tipos ya se registran (Equipo independiente desde `/registrar-equipo`, ver sección "Equipos independientes"; Medio/Tienda/Clínica/Marca desde `/registrar-organizacion`).
2. Más adelante: permisos de colaboración entre organizaciones — por ejemplo, que un Medio con permiso pueda actualizar directamente el link de transmisión de un partido registrado por una Liga, sin pasar por su dueño original.

## Roadmap de negocio — operar sin intervención constante (actualizado 2026-09-14)

Objetivo: que la plataforma genere flujo de cobro real sin que cada venta dependa de una acción manual del dueño. Progreso por fase:

**Fase 0 — Cerrar lo que ya estaba a medias**
- ✅ Payout de Travelpayouts a PayPal configurado.
- ⏳ Aprobación de Booking.com: sin acción de código, solo esperar a que crezca el tráfico y volver a pedir revisión (ver "Pendientes abiertos" arriba).

**Fase 1 — Fundación de confiabilidad**
- ✅ Páginas legales (`/terminos`, `/privacidad`) escritas y **publicadas**: los cuatro datos de `frontend/src/config/legal.js` se llenaron el 2026-09-19, así que `/terminos` volvió a existir y el Aviso de Privacidad quedó completo.
- ✅ Monitoreo de errores (Sentry) en frontend y backend, verificado en producción. Desde PD-62 también recibe lo que falla al arrancar (ver "Cuando falla un paso del arranque").
- ✅ CI en GitHub Actions (pruebas unitarias + build + chequeo de sintaxis en cada push).
- ⏳ Pendiente: subir Render y Neon a un plan de pago. Hoy el servicio se "duerme" y tarda ~40 s en despertar (`PD-03`).
- ✅ Respaldo propio de producción (2026-09-23): ramas semanales en Neon y un archivo cada 4 semanas, restaurado de prueba. Ver "Respaldos".
- ⏳ Pendiente: rotar `CLOUDINARY_API_SECRET` (`PD-21`).

**Fase 2 — Automatizar el cobro (el bloqueador real de fondo)**
No iniciado para el plan Pro. Lo que sí arrancó el 2026-11-14 es comprar en la vitrina de una tienda, con **Mercado Pago de cada tienda**: el dinero le llega directo a ella y CFBAMX no lo toca (ver "Compras en la vitrina"). Lo que se aprenda ahí —la conexión con Mercado Pago, el aviso de pago firmado— sirve después para el plan Pro y para la cobranza. Hoy `PUT /organizations/:id/plan` (`admin.js`) requiere que el admin active el plan "pro" a mano después de un pago fuera de la plataforma (transferencia/PayPal). Lo único que ese plan **hace** hoy es prender el bot de WhatsApp de una tienda — ver "Tiendas y bot de WhatsApp". Reemplazar por checkout self-serve + webhook (Conekta o Stripe — Conekta tiene ventaja en México por soportar OXXO/SPEI) que actualice `plan`/`plan_expires_at` solo, con downgrade automático si el pago falla. Después, evaluar extender el mismo mecanismo a `billing.js`: cobro en línea liga→equipo, y eventualmente equipo→jugador (para que los equipos cobren a sus propios jugadores).

**Fase 3 — Red de seguridad técnica**
En marcha. **Hecho**: las pruebas unitarias corren solas en cada push, con
`node --test` (los números al día están en `docs/ESTADO.md`). Las **once**
suites de punta a punta (`backend/tests/*.e2e.mjs`, una por una en
`backend/tests/README.md`) se corren a mano contra una rama de Neon y **no**
están en el CI, porque necesitan Postgres vivo.

Lo que falta de esta fase:
- **Pruebas de lo que toca la base de datos** — todo `routes/` empieza
  consultando Postgres, así que cubrirlo necesita levantar una base de prueba
  en el CI (un servicio de Postgres en el workflow, o Neon con una rama
  efímera por corrida). Es el paso grande que queda, y donde entraría auth.
- **Monitoreo de uptime y alertas** — hoy Sentry avisa de errores, pero nadie
  avisa si el servicio simplemente no responde (`PD-12`).
- **Que el CI bloquee el deploy** si algo falla: hoy Render y Vercel despliegan
  sin esperar el resultado del CI. Esto no es código, es configuración en
  Render/Vercel (y, del lado de GitHub, un required status check sobre los
  jobs `frontend-build` y `backend-syntax-check`) (`PD-11`).

**Fase 4 — Automatizar el ciclo de vida del cliente**
No iniciado, salvo el rechazo de solicitud de publicación (ya hecho, ver `docs/CHANGELOG.md`). Falta: onboarding automático por correo para organizaciones nuevas. Ojo: aquí decía que `RESEND_API_KEY`/`EMAIL_FROM` ya estaban configurados, y en Render **no lo están** (medido el 2026-10-17 al desplegar la recuperación de contraseña, ver `PD-38`): antes de construir los correos hace falta el dominio y las dos variables. Los tipos de organización pendientes ya se habilitaron (los cuatro se registran).

**Fase 5 — Crecimiento sin esfuerzo manual**
No iniciado. Página de precios pública para el plan "pro", analítica de conversión (hoy `track.js` solo cuenta vistas/clicks de sponsors), SEO/contenido más allá del sitemap actual.

## Roadmap de producto — herramientas para ligas y equipos

> **De esta lista ya están construidos**: Cobranza liga→equipo, cuotas del club
> equipo→jugador con su padrón propio, y la conciliación (quien paga reporta con
> comprobante, quien cobra confirma) en los dos libros. Lo demás sigue siendo
> estrategia, no compromiso de calendario.
>
> Nota de procedencia: esta sección viene de una sesión de planeación con Claude
> (8–14 sep 2026) sobre qué le da a CFBAMX valor real para ligas y equipos —
> el objetivo declarado del proyecto es ser "la casa del fútbol americano en
> México". Es **estrategia de producto, no un compromiso de calendario** — a
> diferencia de "Roadmap de negocio" (arriba), que es infraestructura/operación
> y ya tiene fases en marcha. De esta lista, lo único construido hoy es
> **Cobranza (liga → equipo) V1** — ver sección "Cobranza" arriba.

Principio: **gratis** = quitarle a la liga/equipo el dolor operativo diario (que
abandonen WhatsApp + Excel + Facebook). **De pago** = algo que le genera o le
ahorra dinero real. Una liga se queda cuando (a) su historial vive en la
plataforma, (b) su afición está ahí, (c) cobra por ahí — por eso Cobranza se
adelantó al resto: es lo que hace que el admin de la liga vuelva cada semana.

### Gratuitas — para enganchar

**Para ligas**
- ~~Tabla de posiciones automática (PG-PP-PE, desempates configurables)~~ — **hecho y verificado contra datos reales (septiembre 2026)**, ver "Tabla de posiciones y modelo de competencia".
- Generador de rol de juegos (round-robin por conferencias, respeta sedes compartidas y byes).
- Credencial digital de jugador con QR — el registro de roster (alta manual, plantilla de Excel con logos/CURP/foto) **ya existe**, ver sección "Roster de jugadores" más arriba; falta la parte de credencial/QR para resolver disputas de elegibilidad en la cancha.
- Asignación de cuerpo arbitral (quién pita qué partido, disponibilidad, tarifa) — no existe.
- Aviso de cambios de partido a quien lo sigue — ya existe vía `notifications.js`/web push.

**Para equipos**
- Convocatoria y confirmación de asistencia a partido/práctica (sustituye otro grupo de WhatsApp).
- Lista de juego (game-day roster) exportable.
- Página de equipo para reclutar ("únete a los X") — el perfil de equipo y la tarjeta de jugador compartible ya existen.

### De pago — una vez que dependen de la plataforma

**Para ligas**
- **Inscripciones y pagos en línea** — el siguiente paso natural de Cobranza; ver Fase 2 de "Roadmap de negocio".
- Estadísticas avanzadas / "Liga Pro": la captura por partido y jugador ya existe (`player_match_stats`, `MatchStatsModal.jsx`) — falta la capa agregada (líderes de liga, histórico multi-temporada, tablero para prensa).
- Módulo de patrocinadores self-serve (ya hay tracking de impresiones/clics en `track.js`, falta el checkout).
- Transmisión monetizada (PPV o pase de temporada).
- Dominio propio sin marca CFBAMX; tienda oficial de la liga (`products.js`/bot de WhatsApp ya existen para tiendas tipo `store` —ver "Tiendas y bot de WhatsApp"—, falta adaptarlo a mercancía de liga); módulo de disciplina (expulsión → suspensión automática); credenciales físicas impresas; seguro de jugadores vía aseguradora aliada.

**Para equipos**
- ~~**Cobro de cuotas a jugadores** (equipo → jugador)~~ — **hecho**, y resultó ser gratuito y no de pago: es lo que engancha al club (su historial de cobranza vive en la plataforma y no se va con el tesorero que sale cada año). Ver sección "Cuotas del club" más arriba. Lo monetizable de encima sigue pendiente: pasarela con comisión, y los servicios alrededor (uniformes, seguro, viajes).
- Video/film del partido con recorte de jugadas (Hudl más barato).
- Tienda del equipo (uniformes, fan gear); scouting de rivales de la misma liga; vitrina de reclutamiento para universidades/LFA.

### Orden sugerido (revisar contra lo ya avanzado)

Orden original propuesto: 1) tabla de posiciones + generador de calendario, 2) roster + credencial QR, 3) inscripciones/pagos en línea, 4) estadísticas por jugador, 5) patrocinadores self-serve. **En la práctica se adelantó Cobranza (liga→equipo) antes que el resto** porque resolvía el dolor más agudo hoy (cobranza semanal por WhatsApp) — orden válido, esto es una guía, no una secuencia obligatoria.

### Estrategia de entrada (sin construir todavía)

Todo lo operativo gratis el primer año; ofrecer migrar la temporada pasada desde su Excel; priorizar flag/tochito infantil-juvenil (menos herramientas legado que reemplazar, crecimiento fuerte de cara a LA 2028); conseguir una liga ancla bien montada y visible para que las demás sigan. El módulo de pagos (Cobranza → cobro en línea) es el punto de no retorno: en cuanto una liga cobra por la plataforma, no se va.
