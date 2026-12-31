# Changelog

Lo que se construyó y se cerró, con su fecha y su verificación. Es el histórico
del proyecto: sirve para entender **por qué** algo quedó como quedó, y varias
entradas traen el post-mortem del bug que las provocó.

- Lo que sigue **abierto** vive en "Pendientes abiertos" del [README](../README.md).
- El detalle **vigente** de cada dominio (cobranza, posiciones, roster, …) vive
  en la sección correspondiente del README, no aquí.
- Las reglas de trabajo están en [CLAUDE.md](../CLAUDE.md).

---

## Diciembre 2026

### Cambios

- **El servidor arranca más rápido: los 300 pasos del esquema van en un solo viaje (2026-12-31,
  parte de PD-03).** Cada paso era una ida y vuelta a la base, y en Render sumaban 18.8 s de los ~40
  que tarda en despertar. README, "Los 300 pasos, en un viaje".
  - **Cuánto baja.** Contra `desarrollo-local`, de 12.6 s a 0.6. En Render debería quedar en poco más
    de 20 s en total; falta medirlo. PD-03 sigue abierto porque Render se sigue durmiendo.
  - **Lo que encontró medirlo.** Mientras un servidor arranca, las consultas de otro que ya está
    atendiendo se quedaban esperando a que acabaran los pasos: 12.3 s una consulta de equipos. Le
    podía pasar a quien entrara durante un despliegue. Ahora, 0.3.
  - **Qué no cambia.** Un paso que falla sigue perdiendo solo ese paso, y el correo de Sentry dice lo
    mismo. No se tocó ningún paso.
  - **Verificado en `desarrollo-local`.** El código de antes y el nuevo, en bases vacías y con las
    mismas siete fallas a propósito: mismo esquema, mismas fallas con el mismo texto. Sobre los datos
    de la rama, por el pooler y tres arranques seguidos: del segundo en adelante no se mueve una fila
    (el primero movió las de los rellenos que corren siempre, en ligas de las suites). Tres servidores
    a la vez se esperan y los tres quedan bien. Las once suites: 1,320 comprobaciones y 0 fallas, en
    119 s (antes 185). Unitarias: 1060 (550 + 510), 5 nuevas.
  - En producción desde el 2026-12-31.

- **`styles.css` y `db.js` se parten en tramos (2026-12-31, cierra PD-28).** Eran los dos archivos
  más largos que quedaban, con 7,344 y 2,845 líneas. Nada cambia en la app. README, "Los estilos,
  por partes" y "El esquema, por partes".
  - **`styles.css` ya solo dice el orden**, y las reglas están en veinte archivos de `styles/`. El
    más largo tiene 888 líneas.
  - **`db.js` se queda en 266**: la conexión, el candado contra producción y cómo se corre un paso.
    Los 300 pasos están en once archivos numerados de `config/schema/`; el más largo, de 359.
  - **Por qué ahora sí.** El pendiente decía que no convenía: en CSS el orden decide qué regla gana,
    y a `db.js` había que congelarle los pasos viejos. Cortados en tramos seguidos no hace falta ni
    una cosa ni la otra, porque nada cambia de lugar.
  - **Lo que encontró hacerlo.** `styles.css` traía desde hace meses un letrero de "pega estos
    estilos al FINAL", y el aviso de que falta el índice de la mensualidad decía que una migración
    que falla no avisa; desde PD-62 sí avisa.
  - **Dos pruebas nuevas** cuidan lo que se arriesga al partirlos: un archivo que nadie agregó a la
    lista, y un paso que usa una tabla que todavía no existe. Ninguna de las dos daría error sola.
  - **Verificado.** La compilación del frontend da los mismos 88 archivos, byte por byte, así que no
    se abrió en el navegador. El arranque manda a Postgres los mismos 305 mensajes en el mismo orden;
    solo cambia la sangría. En bases vacías de `desarrollo-local`, el código de antes y el nuevo dejan
    el mismo esquema (1,419 piezas, 0 diferencias), y un paso roto a propósito pierde solo ese paso.
    Las once suites: 1,320 comprobaciones y 0 fallas. Unitarias: 1055 (545 + 510), 6 nuevas.
  - En producción desde el 2026-12-31.

- **`manage.js` se parte por tema (2026-12-31, parte de PD-28).** Tenía 2,617 líneas y todo lo que
  una liga administra; ahora tiene 38 y solo junta seis archivos de `routes/manage/`: estructura del
  torneo, partidos, Excel, equipos, sedes y competencia. El más largo queda en 594. Nada cambia en
  la app: son las mismas direcciones con los mismos permisos.
  - **El Excel va aparte de los partidos.** Los dos importadores son unas 500 líneas y no comparten
    nada con editar un partido: juntos volvían a dejar un archivo de más de mil.
  - **Se movió sin reescribir.** Las 58 rutas y las 20 funciones que usan son idénticas letra por
    letra a las de antes, y ningún archivo usa algo que no importa.
  - **Una prueba nueva** (`rutasDeManage.test.mjs`) cuida lo que se arriesga al partirlo: que dos
    archivos definan la misma ruta y uno tape al otro, que una se quede sin montar o que no pida
    sesión.
  - **Verificado contra `desarrollo-local`**: las once suites, 1,320 comprobaciones y 0 fallas, que de
    paso corren sobre el arranque nuevo de PD-62. Unitarias: 1049 (542 + 507), 4 nuevas. En el
    navegador no se abrió: el frontend solo cambia en un comentario.
  - PD-28 seguía abierto con `styles.css` y `db.js`; se cerró el mismo día, en la entrada de arriba.
  - En producción desde el 2026-12-31.

- **Si falla un paso del arranque, llega un correo (2026-12-31, PD-62).** Cada vez que el
  servidor arranca corre 300 pasos sobre la base, y el que fallaba lo hacía sin dejar rastro.
  Ahora la falla se manda a Sentry, que escribe el correo. README, "Cuando falla un paso del
  arranque".
  - **Qué cambia al arrancar.** Nada para quien usa la app: un paso que falla sigue sin detener el
    arranque. El log dice cuántos pasos corrieron, cuánto tardaron y cuáles fallaron. Si la API no
    arranca, Sentry también se entera; antes tampoco.
  - **Lo que encontró correrlo.** Un error de sintaxis en un paso deshacía además otros que ya
    habían salido bien, y el servidor arrancaba como si nada: en una base vacía quedaban 308 de
    1,419 piezas del esquema. Ahora pierde solo su paso.
  - **Lo que no sale.** Ni el `detail` de Postgres, que en el padrón trae un CURP, ni nada desde un
    arranque local o una suite.
  - **Verificado en la rama `desarrollo-local`.** En bases temporales vacías, el código de antes y el
    nuevo dejan el mismo esquema, sin una diferencia; sobre los datos de la rama, 60 tablas y
    19,782 filas idénticas antes y después. Servidores con fallas a propósito contra un Sentry de
    mentira: un paso que falla, error de sintaxis, nada guardado, la base que no contesta y fuera
    de Render. Con el Sentry de verdad, a Alfredo le llegó el correo de la falla de prueba.
    Unitarias: 1045 (538 + 507), 16 nuevas. Las once suites no se corrieron: ninguna ruta cambia.
    En Render no se ha visto fallar un paso.
  - En producción desde el 2026-12-31.

- **Quien sale de una liga ya no se lleva los links de entrega (2026-12-30, PD-60).** Desde el
  cambio de abajo, quitar a alguien cancela las invitaciones pendientes que pudo copiar. Los
  links de "Entregar perfil" de los equipos de esa liga, que también veía, seguían vivos. README,
  "Salir de una organización".
  - **Lo que decidió Alfredo.** Se cancelan también, y la ventana dice de qué equipos, con sus
    nombres: a cada representante hay que mandarle otro. Lo mismo al bajar a alguien a tesorero o
    a visor. Si se retira por su cuenta, siguen vivos.
  - **Los avisos.** El de quien salió dice de qué equipos se canceló el link. El de un equipo que
    toma control de su perfil dice quién lo recibió: antes decía "el equipo ya inició sesión", y
    es lo único con lo que una liga se da cuenta de que su link lo usó otra persona. Son los
    mismos avisos: el catálogo sigue en 34.
  - **Lo que encontró el navegador**: con nombres reales, la lista salía "Zorros y Águilas". La
    base ordena los acentos al final; ahora se ordena en español, y la suite trae un equipo con
    acento para que no regrese.
  - **Verificado contra `desarrollo-local`**: `invites-roles` pasa de 460 a 487 comprobaciones, 0
    fallas, y el código de antes falla en 18. Usar el link y quitar a esa persona en el mismo
    instante: 8 de 8 terminan en una sola de las dos cosas. Las otras diez suites no se corrieron:
    ninguna toca estas rutas. Unitarias: 1029 (522 + 507), 4 nuevas. En el navegador, a 1280 y a
    360 px. Sin probar con cuentas reales.
  - **De paso**, la suite ya no cuenta los avisos de toda la rama para decir que a una tienda no
    le llega ninguno: fallaba si corría otra al lado.
  - **Lo que dejó a la vista**, sin arreglar aquí: PD-61.
  - En producción desde el 2026-12-30.

- **Un dueño se puede retirar (2026-12-30, PD-32).** El README decía que todos los dueños son
  iguales y que quien quiera se retira; la pantalla le pedía a cualquiera "ceder el puesto", y a
  otro dueño no se le podía quitar. Alfredo decidió las cuatro preguntas que faltaban. README,
  "Salir de una organización".
  - **Lo que decidió.** Nadie cede nada: si se va el dueño que estaba guardado como principal,
    el puesto pasa solo al más antiguo que quede. Un dueño puede quitar a otro. Al quitar a
    alguien se cancelan las invitaciones pendientes que pudo copiar; si se retira por su cuenta,
    no. Y a quienes se quedan les llega un aviso.
  - **En pantalla.** "Quién tiene acceso" pierde "Hacer principal" y gana "Quitar" y "Cambiar
    rol" sobre otro dueño. Las ventanas dicen cuántas invitaciones se cancelan y, en una tienda,
    que los cobros siguen llegando al Mercado Pago de quien se va. Quien se retira llega a "Mi
    panel" en vez de quedarse en una pantalla que le decía "No tienes permiso".
  - **Lo que el pendiente no decía.** `db.js` vuelve a dar de alta como dueño, en cada arranque,
    a quien esté en `owner_user_id`. Quitar solo el candado habría hecho que quien se retira
    regresara con el siguiente despliegue.
  - **Un hueco que ya existía**, encontrado leyendo el código. A un administrador que quitaban le
    bastaba con haber guardado un link pendiente para volver a entrar mientras siguiera vivo. Se
    cierra aquí, también al bajar a alguien de rol.
  - **Se quitó** `POST /organizations/:id/transfer-owner`. Aviso nuevo, `org_member_left`: el
    catálogo pasa de 33 a 34.
  - **Verificado contra `desarrollo-local`**: `invites-roles` pasa de 417 a 460 comprobaciones, 0
    fallas, y contra el código de antes marca 28. Dos dueños que se retiran al mismo tiempo: sin
    el candado de la base, 14 de 15 veces la organización se quedaba sin nadie; con él, 0 de 15.
    Las otras diez suites no se corrieron: ninguna toca estas rutas. Unitarias: 1025 (519 + 506),
    25 nuevas. En el navegador, a 1280 y a 360 px. Sin probar con cuentas reales.
  - **Lo que dejó a la vista**, sin arreglar aquí: PD-60, que se cerró el mismo día (arriba).
  - En producción desde el 2026-12-30.

- **Un partido no sale de su liga (2026-12-29, PD-56).** Era P0. README, "Un partido no sale
  de su liga".
  - **El hueco.** Al crear o editar un partido, el servidor revisaba que el partido fuera de
    quien lo manda, y no a dónde lo mandaba: aceptaba la categoría, la rama, la sede, el grupo,
    la conferencia y la fase de otra liga. Una liga podía publicar un partido en el calendario
    de otra, y desde ahí solo la otra lo podía corregir o borrar. No enseñaba datos de nadie, y
    desde las pantallas no se podía: había que mandar la petición a mano.
  - **El arreglo.** `utils/lugarDelPartido.js`, una sola función para las dos rutas: todo lo
    que llega con un partido es de su liga, y la rama, de su categoría. Lo que no, contesta 400
    y no guarda nada de esa petición. Un id borrado o mal escrito también contesta 400; antes,
    500.
  - **Si llegó a pasar.** En lo público de producción, no: los 477 partidos publicados de las 3
    ligas están en una categoría, una rama y una sede de su propia liga (API pública, solo
    lectura, el mismo día). Los borradores y las ligas sin publicar no se han revisado. En
    `desarrollo-local`, 0 de 1,047.
  - **Verificado contra `desarrollo-local`**: las once suites, 0 fallas. `enlace-de-equipos`
    pasa de 82 a 111 comprobaciones con su sección 14, que contra el código de antes marca 22
    fallas. Además se calculó, en solo lectura, lo que manda cada una de las tres pantallas que
    editan un partido para los 1,193 que había al terminar: solo se rechazan 2, que son los que
    la propia prueba ensució al correr contra el código de antes. Unitarias: 1000 (503 + 497),
    13 nuevas. Las pantallas no cambiaron y no se abrieron en el navegador.
  - **Lo que dejó a la vista**, sin arreglar aquí: PD-59.
  - En producción desde el 2026-12-29.

- **Un equipo vive en varias ligas (2026-12-29, PD-07).** Alfredo contestó las cuatro
  preguntas que faltaban, y con eso `teams.league_id` dejó de significar dos cosas: dice qué
  liga creó al equipo, y da permisos solo mientras no se entrega. Cierra PD-07. README, "Un
  equipo vive en varias ligas".
  - **Lo que decidió.** A un equipo que ya existe la liga lo invita y el equipo acepta. El
    perfil de uno entregado lo edita solo el equipo. El roster de torneo lo siguen capturando
    los dos. Y por uno sin entregar contesta la liga que lo creó.
  - **En pantalla.** Equipos, en el panel de una liga, suma "Invitar equipo", las invitaciones
    sin contestar, "Sacar de la liga" y el filtro "De otra liga", y ya no ofrece "Editar" en
    los que no administra. El panel de un equipo enseña la invitación arriba y dice todas sus
    ligas. Dos avisos nuevos en la bandeja, la invitación y su respuesta: el catálogo pasa de
    31 a 33.
  - **Tres rutas que se quitaron**, y ninguna tenía pantalla: agregar un equipo a la liga sin
    preguntarle, invitarlo a un torneo igual, y una búsqueda que a cualquier cuenta le
    contestaba con todos los datos de cualquier equipo, también de ligas sin publicar. Además,
    la liga que creó a un equipo ya no lo puede eliminar si juega en otra: se llevaría la
    cuenta y los rosters de esa otra.
  - **Editar un partido ya no le quita su equipo.** Cada edición volvía a buscar a los dos
    equipos por nombre, y el que ya no salía en la búsqueda se quedaba sin enlace: capturar el
    marcador de alguien que cambió de nombre, o que salió de la liga, sacaba el juego de la
    tabla sin avisar. En `desarrollo-local`, 30 de los 916 enlaces se habrían perdido en su
    siguiente edición, todos de ligas que crean las suites. La ventana tampoco dejaba guardar:
    el equipo es obligatorio y ya no estaba en la lista. README, "Editar un partido no le quita
    su equipo".
  - **Entrar a una liga sin publicar no saca a un equipo del home.** "Mostrar en el home" solo
    contaba si no jugaba en ninguna liga, así que aceptar la invitación de una privada lo
    desaparecía. Ahora sale si juega en una liga publicada o si él lo decidió, y el Panel Admin
    dice cuál de las dos.
  - **La liga ya no recibe los ajustes de las cuotas de un club**: si cobra mensualidad, qué día,
    desde cuándo y si manda recordatorios. No salían en ninguna pantalla, pero viajaban con la
    fila del equipo cada vez que la liga abría su panel.
  - **Verificado contra `desarrollo-local`** con el código final: las once suites, 0 fallas.
    `billing-multiliga` pasa de 26 a 88 comprobaciones, `enlace-de-equipos` de 65 a 82 e
    `invites-roles` de 415 a 417; con la búsqueda de antes, la sección 13 de enlace marca 8
    fallas. En el navegador, a 1280 y 390 px, con dos ligas y cinco equipos armados por la API:
    invitar, cancelar, aceptar y no aceptar, sacar de la liga, la bandeja, Panel Admin, la
    ventana de editar un partido en las tres pantallas que la usan y el botón del home. Las
    pantallas nuevas con el backend de antes, sin errores: así están unos minutos al desplegar.
    Unitarias: 987 (490 + 497), 35 nuevas. Sin probar con cuentas reales ni en un teléfono.
  - En producción desde el 2026-12-29.
  - **De paso**, `predicciones.e2e.mjs` traía otra fecha fija que ya había caducado
    (`'2026-12-12T18:00'`): ahora es una semana después del día en que se corre.

- **No hay traspasos de jugadores, y la ruta que los hacía enseñaba el CURP de cualquiera
  (2026-12-29, PD-55).** Nació P0 y se cerró el mismo día. README, "Un roster es un documento,
  no un perfil".
  - **El hueco.** `POST …/roster/:playerId/move` tomaba a cualquier jugador por su id y
    contestaba con su CURP y su fecha de nacimiento, sin comprobar de quién era. Ninguna
    pantalla la usaba, pero bastaba una cuenta, porque cualquiera puede registrar una liga: con
    eso se podían leer, uno por uno, los rosters de toda la plataforma. Salió leyendo el código
    para PD-07 y se reprodujo con datos de prueba antes de quitarla. Usarla dejaba rastro —cerraba
    el renglón del jugador en su equipo y le abría otro en el de quien la pedía—, y en producción
    no se ha buscado.
  - **La decisión.** Alfredo la quitó en vez de arreglarla: un roster es un documento con el
    que la liga identifica a sus jugadores, no un conjunto de perfiles que se mueven de equipo.
    Quien cambia de equipo deja de salir en un roster, y el nuevo lo captura en el suyo.
  - **La misma pregunta faltaba en dos lugares más**, con menos daño: las estadísticas a mano y
    la captura por jugada aceptaban a un jugador de otro equipo, y el box score, que es público,
    enseñaba su nombre. Ahora los dos piden que esté o haya estado en ese roster.
  - **Verificado**: `pase-de-lista` de 97 a 101 comprobaciones y `plays` de 76 a 78, 0 fallas.
  - En producción desde el 2026-12-29: ahí se cerró el hueco.
  - **Lo que dejó a la vista**, sin arreglar aquí: PD-56 (P0), PD-57 y PD-58.

- **Imagen de una jornada completa y de la temporada de un equipo (2026-12-23).** Lo pidió
  Alfredo: ya se podía generar la de un partido. Dos botones "Generar imagen" nuevos en el
  calendario, en "Ver por: Jornada" y en "Ver por: Equipo", en publicación e historia, sobre
  la cancha de pie de la tabla. La de la jornada es neutra; la de la temporada lleva el color
  del equipo y su nombre en la end zone. README, "Las imágenes del calendario". Sin tocar el
  backend.
  - **Lo que se movió.** `shareCardField.js` suma lo que comparten las dos (acomodar una
    lista de nombres, un texto chico y el pie). Un solo botón para ambas,
    `CalendarImageButton.jsx`. Y "Ver por: Jornada" ya dice "PLAYOFFS", como el calendario
    completo: decía "PLAYOFF".
  - **Verificado** en Chrome con los datos públicos de siete torneos (ONEFA 2025 y 2026, LFA
    2024 a 2027 y PFL), leídos en solo lectura: un detector sobre `fillText` no encontró nada
    recortado, encimado ni fuera de la cancha en ninguna jornada ni temporada, jugada o por
    jugarse. Con datos alterados solo en memoria (en vivo, sin marcador, sin fecha, empates,
    sin logos, hasta 40 partidos) solo se recortan nombres y sedes larguísimos. Por la página
    real a 1280, 360 y 320 px, y en la compilación. Las imágenes de un partido, la tabla, el
    ranking y el bracket salen iguales: 83 comparadas contra el código anterior, sin más
    diferencia que el ruido del control. Unitarias: 952 (476 + 476), 22 nuevas.
  - En producción desde ese día (`daf77f0`): CI verde, Vercel publicado y comprobadas por
    Alfredo en el sitio público. Sin probar en un teléfono real, en Safari (solo simulado
    sin `letterSpacing`) ni con el panel nativo de compartir.
- **Las notas van en el mismo commit que el cambio (2026-12-23).** Lo pidió Alfredo: cada
  despliegue pedía un segundo commit solo para quitar "Sin desplegar". Es la regla 12 de
  CLAUDE.md. De paso se corrigieron otras tres notas que seguían diciéndolo.

- **El pase de lista ya tiene su suite, y encontró dos bugs (2026-12-06, PD-25).**
  El segundo del bloque de los grandes. Cierra PD-25; PD-54 nació y se cerró en el
  mismo cambio.
  - **`pase-de-lista.e2e.mjs`, la undécima suite.** Lo que el 2026-09-20 se probó
    a mano y nunca corrió solo, más lo que esa vez no se miró: quién lo lee (la
    liga los dos equipos; el coach solo el suyo y sin botones; el tesorero, nadie
    de fuera ni la liga vecina), quién lo marca, los cinco casos del `PUT`
    —marcar, repetir el mismo envío sin una fila de más, corregir, ignorar al
    rival, desmarcar y vaciar— y lo que se rechaza entero sin tocar una fila; un
    partido a medio conectar y uno sin rama; la baja cortada en hora de México
    (un partido de hoy a las 8 pm, que en UTC ya es mañana); quien vuelve a darse
    de alta aparece una vez; un envío viejo de la cola sin señal con un alta ya
    borrada; el acumulado en tres cifras, sin porcentaje, comparado contra la
    suma de las listas de cada partido; y que ni el roster publicado ni la tarjeta
    traigan la asistencia. Da de alta seis cuentas.
  - **Bug 1: el acumulado contaba un partido menos.** La lista de un partido
    enseña a quien ya tiene marca en él aunque se haya dado de baja antes (un
    partido pospuesto, una captura sin señal); el acumulado escribía la misma
    regla sin esa tercera condición, así que no contaba ese partido como
    convocable y "sin marcar" salía de menos. Lo encontró la comparación contra
    las listas. Ahora el acumulado lleva las tres.
  - **Bug 2, PD-54 (habría sido P0: podía perder datos): la marca de un jugador
    traspasado al rival.** Pablo pasa de ALFA a BETA y se enfrentan; BETA lo marca
    presente. Esa marca salía **también en la lista de ALFA**, ALFA no la podía
    quitar, y si lo marcaba ausente **sobrescribía la de BETA**, que pasaba a verle
    una falta a alguien que sí jugó con ellos. Se encontró leyendo la consulta
    para escribir la suite y se reprodujo contra `desarrollo-local` antes de
    tocar nada. Ahora la marca es del equipo que la puso: la lista, el resumen y
    el acumulado leen solo las de ese equipo, y el `ON CONFLICT` del `PUT` no
    sobrescribe la del otro (ese renglón sale en `ignoradas`). README, "La marca
    es del equipo que la puso", con el caso que se dejó así a propósito.
  - **Verificado.** Contra `desarrollo-local`, la suite con 97 ok y 0 fallas; con
    el código de antes, 8 fallas (2 del acumulado, 6 del traspaso) y todo lo demás
    en verde. `plays.e2e.mjs`, que arma su panel con la misma consulta de la lista,
    76 ok y 0 fallas. En solo lectura, el SQL de HEAD contra el nuevo sobre los
    datos copiados de producción: 221 listas de partido y 76 acumulados idénticos;
    solo cambian los de las ligas que crearon las suites de ese día. Unitarias
    930 (476 + 454), una nueva: que la condición del equipo no se le caiga a la
    consulta de la lista.

- **Guardar la ficha de un equipo es todo o nada (2026-12-06, PD-15).** El
  primero del tercer bloque de la revisión de los pendientes de código, el de los
  grandes que van uno por uno. Cierra PD-15.
  - **El bug.** `PUT /manage/teams/:id` son hasta tres escrituras —el equipo, su
    color y su organización— y el color se revisaba después de la primera: un
    "verde" tecleado junto al selector contestaba 400 con el nombre, la ciudad y
    los links ya guardados. Ahora el color se revisa antes de escribir, y las tres
    escrituras van en una transacción.
  - **`db.transaction(async (tx) => …)`, nueva.** Saca un cliente del pool y manda
    todo por él de `BEGIN` a `COMMIT`; si el callback lanza o una consulta falla,
    `ROLLBACK` y el error sigue su camino; si el `ROLLBACK` también falla, la
    conexión se descarta en vez de volver al pool; y una consulta que llega
    después del `COMMIT` falla con su propio error. La traducción de `?` y el
    envoltorio `.get()`/`.all()`/`.run()` salieron de `db.js` a
    `config/consultas.js`, que no importa `pg`, para probarlos sin Postgres. La
    prueba de los `?` (`sqlPlaceholders.test.mjs`) revisa también las consultas
    de `tx.prepare`. README, "La ficha de un equipo" → "Guardar es todo o nada";
    CLAUDE.md ya nombra la transacción junto a la sentencia única con CTEs.
  - **Verificado.** Contra el pooler de `desarrollo-local`, sin escribir ninguna
    fila, 10 comprobaciones: fuera de la transacción dos consultas son dos
    transacciones; dentro, el mismo número de transacción y la misma tabla
    temporal; `txid_status` la da por `committed` al terminar y por `aborted` si
    el callback lanza o una consulta falla (una división entre cero); y las
    conexiones del pool contestan después, ninguna apartada. Con un backend de
    pruebas en el 4100: `enlace-de-equipos.e2e.mjs` 65 ok con la sección 12
    nueva, que con el código de antes marca 1 falla —el nombre y la ciudad
    guardados con el 400—; `predicciones.e2e.mjs` 95, `premios.e2e.mjs` 101,
    `compras.e2e.mjs` 135 e `invites-roles.e2e.mjs` 415; 0 fallas. Unitarias:
    929 (475 backend y 454 frontend), 9 nuevas.
  - **De paso: tres suites tenían una fecha que caducó.** `predicciones`, `premios`
    y `compras` creaban los partidos que se votan el `'2026-12-05T18:00'` fijo, y
    desde el 2026-12-06 no dejaban votar ("Ya no se puede votar, el partido ya
    empezó"). Ahora es una semana después del día en que se corren, que cabe en
    los 30 días de la lista donde una tienda pone un premio. `predicciones` traía
    además un `'2026-12-19'` que se habría caído en dos semanas.

- **Los tres pendientes de código que tocaban la cobranza (2026-12-06).** El
  segundo bloque de la revisión de los pendientes de tipo "código": los que piden
  las dos suites de cobranza antes y después. Cierra PD-47, PD-33 y PD-27.
  - **PD-47 · Cancelar un cargo tiene su aviso.** `billing_payment_recorded`
    servía para registrar un pago, confirmar uno reportado y cancelar un cargo, y
    la bandeja enseñaba los tres como "✅ Pago registrado". Cancelar un cargo es
    ahora `billing_charge_voided` ("↩️ Cargo cancelado") en los cuatro lados: la
    ruta, `PERMISO_POR_AVISO` (`cobranza_liga`), `TYPE_META` y el catálogo, que
    pasa a 31 avisos. De paso, cancelar dos veces el mismo cargo ya no avisa dos
    veces. Los avisos guardados se quedan con su tipo (regla 4); en producción no
    hay ninguno de cobranza.
  - **PD-33 · La cobranza diaria ya no esconde su error ni pierde el día.** Los
    dos recordatorios devuelven `error` en vez de tragárselo, las tres fases
    salieron a `utils/cobranzaDiaria.js`, y `runOncePerDay` recibe `terminada`:
    si una fase falló, guarda el resultado con el error y deja el día abierto, y
    la siguiente llamada pasados 15 minutos lo retoma (las tres fases son
    idempotentes, así que eso solo completa lo que faltó). La respuesta del cron
    sube `billing_reminders_error` y `player_billing_reminders_error`, `cron.yml`
    sale en rojo con cualquiera de los tres errores de la cobranza —antes solo
    con `partidos_error`—, y Panel Admin → Cron dice "Falló" con la fase y su
    error.
  - **PD-27 · Los cuatro menores del panel del club.** M2: el CURP no se repite
    dentro de un padrón —índice único `idx_club_members_team_curp`, y la misma
    validación en la edición y el importador, con 409 y nunca 500—. M3: el
    overview manda el `id` de cada miembro, como el alta y la edición, y
    `member_id` queda para los movimientos. M6: Jugadores pide
    `GET /player-billing/teams/:id/members`, el padrón sin saldos ni libros. M7:
    "Por cobrar" sigue sumando a las bajas que deben y lo dice debajo ("incluye
    $900 de 1 baja"), en Resumen y en Cuotas.
  - **Verificado contra `desarrollo-local`**, con un backend de pruebas en el
    4100. Las suites, antes y después: `billing-league.e2e.mjs` de 21 a 27 ok,
    `billing-player.e2e.mjs` de 40 a 59 ok (secciones 12 a 14 nuevas),
    `billing-multiliga.e2e.mjs` con 26 ok las dos veces, y después
    `invites-roles.e2e.mjs` con 415 ok y la frontera de `/members` (la liga no
    entra); 0 fallas en todas. **Control positivo**: con el código de antes, la
    suite nueva de la liga da 3 fallas, justo en lo arreglado, y la del club
    truena con el contrato viejo. PD-33 se probó aparte con el bloque diario
    real y una falla simulada, dentro de una transacción con `ROLLBACK`: 11
    comprobaciones —el día queda abierto con el error, antes de 15 minutos se lo
    salta, después lo retoma y lo cierra limpio— y ninguna fila escrita.
    Unitarias: 920 (466 backend y 454 frontend), con 9 nuevas del candado diario.
  - **En el navegador**, con un club armado por la API: Resumen y Cuotas con
    "incluye $900 de 1 baja", Jugadores pidiendo solo `/members`, la edición con
    un CURP repetido (409, el mensaje en la ventana y la ventana abierta) y luego
    uno bueno (200), la bandeja del equipo con "Cargo cancelado" junto a un "Pago
    registrado", y Panel Admin → Cron con un día que falló, a 1280 y 360 px.
  - **Censo de solo lectura de producción**, autorizado por Alfredo para esto:
    0 filas de padrón, 0 movimientos en los dos libros y 0 avisos de cobranza.
    El índice único no choca con nada y ningún aviso viejo cambia de etiqueta.
  - **En producción desde el 2026-12-06 (`1ea0e8d`).** CI verde; Vercel publica
    "Cargo cancelado", las etiquetas nuevas de la sección Cron y la llamada a
    `/members`; Render contestó 401 sin sesión en
    `GET /player-billing/teams/:id/members` a los 64 s del push (antes, 404).
    GitHub lee el `cron.yml` nuevo; su primera corrida con la revisión de la
    cobranza es la siguiente programada. El índice del CURP se crea al arrancar
    y no se comprobó en la base de producción: no hubo otra consulta.

- **Ocho pendientes que se arreglaban con código, en una tanda (2026-12-06).**
  Alfredo pidió revisar los pendientes de tipo "código": los 17 seguían abiertos,
  y se tomaron los ocho chicos que no tocan dinero ni permisos. Cierra PD-24,
  PD-36, PD-41, PD-42, PD-43, PD-44, PD-45 y PD-49.
  - **PD-43 · El recordatorio de WhatsApp a un tutor.** `numeroDeWhatsApp`
    (`utils/leagueDisplay.js`, que ya usaban los contactos de una liga) le pone el
    52 a un número de diez dígitos; un número incompleto abre WhatsApp con el
    mensaje para elegir a quién, en vez de mandarlo a un número que no existe.
    Prueba unitaria nueva.
  - **PD-45 · Un logo que no carga.** `Casco` cae a las iniciales, como un equipo
    sin logo. En el navegador, con un logo de equipo y uno de partido contestando
    404: los dos cascos con iniciales y ninguna imagen rota; el mismo detector
    contra el sitio público, con el código de antes, sí encuentra la rota.
  - **PD-42 · Organizaciones de equipos borrados.** `GET /admin/organizations`
    deja fuera la organización de un equipo que ya no existe (`t.id IS NOT NULL`).
    La consulta de HEAD contra la nueva, en solo lectura contra `desarrollo-local`:
    salen exactamente las 35 organizaciones de equipo sin equipo y las otras 232
    quedan idénticas columna por columna. En producción no se midió.
  - **PD-49 · El 404 de la vitrina.** Con las compras apagadas,
    `GET /shop/stores/:id` contesta `{ selling: false }`; una tienda que el público
    no ve sigue en 404, prendidas o no. `compras.e2e.mjs`: 135 ok y 0 fallas, con
    tres comprobaciones nuevas en la sección 18.
  - **PD-44 · La página de un torneo.** La portada sigue la regla de la de una
    liga (entera, sin estirar, hasta 420 px de alto): la del TAZÓN MÉXICO 2025 se
    estiraba a 1032×689 y ahora se pinta a 629×420, y el nombre del torneo sube de
    846 a 578 px. Los equipos van dentro del panel en `TeamStrip`; se fueron
    `TeamCard.jsx`, `.team-grid`, `.team-card` y `.league-page-cover-img`. Ningún
    torneo público tiene hoy más de una rama, así que la lista de equipos se probó
    simulando una segunda: orden con acentos, la ficha abre y cierra, el caso sin
    equipos y la portada rota, a 1280 y 360 px sin deslizar.
  - **PD-36 · La tabla de posiciones en el celular.** Medida con los datos
    reales: la de ONEFA (por conferencia, con AVG) pedía 419–439 px y no cabía ni
    en 412; la de la LFA se pasaba 14 px a 360. Alfredo eligió esconder en el
    teléfono JJ, el récord de conferencia o grupo y Racha en una tabla que trae
    columnas de más, y el relleno lateral bajó de 6 a 4 px. Desde 360 caben las
    cinco tablas públicas medidas, en ONEFA 2025 y 2026 y la LFA, que conserva sus
    ocho columnas; en la computadora salen todas.
  - **PD-41 · Las pestañas de la ventana Competencia.** Pedían 355 px y
    empujaban la ventana de lado (41 a 133 px). En el teléfono se reparten el
    ancho, como las del calendario: caben desde 360, y en 320 se desliza la barra
    y no la ventana. De paso: si su carga fallaba, el panel entero de la liga se
    cambiaba por "Algo salió mal"; ahora la ventana enseña su error.
  - **PD-24 · La ficha del padrón.** Sus rejillas eran `1fr` y desbordaban (554 y
    562 px contra 407); ahora usan `.field-row` y una variante nueva de tres
    columnas, `.field-row--3`, y en el teléfono se apilan. Cuota y Situación van una
    debajo de la otra para que la explicación de cada situación no se corte. De
    320 a 1280 px el modal ya no se desliza.
  - Las pantallas se revisaron con vite y la API pública de producción en solo
    lectura (todo lo que no fuera GET se abortaba), y las dos ventanas montadas
    sueltas, sin sesión ni base. Sin probar en un teléfono real.
  - **En producción ese mismo día (`ca4ac0f`).** El primer push (`939d254`) subió
    solo el borrado de `TeamCard.jsx`: el `git add` falló en silencio porque esa
    ruta ya no existía, y su CI falló al compilar; Vercel no publicó nada roto y el
    segundo commit trajo el resto. Con `ca4ac0f`: CI verde, Vercel publicado y
    Render contestando `{"selling":false}` en la vitrina de Deportes Cancún, que
    antes del push daba 404. En el sitio público, en un navegador limpio y solo con
    lecturas: la portada del TAZÓN MÉXICO 2025 a 1032×420 con el nombre a 578 px,
    las dos tablas de ONEFA 2026 y la de la LFA a 360 px sin deslizar, y la vitrina
    sin errores en la consola. Organizaciones del Panel Admin no se revisó en
    producción: pide la sesión de admin.

- **Los links de la liga y los de cada equipo salen juntos en un partido, y
  ninguno pisa al otro (2026-12-03).** Lo pidió Alfredo al revisar lo que dejó
  PD-19: *"uno lo puso el equipo por algo y el otro lo puso la liga por algo, así
  que en lugar de pelear el espacio, simplemente que aparezcan ambos"*. Hasta ese
  día un partido tenía una sola lista de links y los del equipo se copiaban
  adentro: al guardar su ficha, `syncTeamLinksToMatches()` reescribía, exacta, la
  lista de cada partido suyo sin terminar, y borraba lo que la liga hubiera
  pegado. "Sin terminar" era casi todo: en la API pública, 138 partidos de ONEFA
  ya jugados seguían como programados, y 93 traían un link que no es de ninguno
  de sus equipos, casi siempre el video del juego. Desde `8a7709a` la copia
  alcanzaba además los partidos de otras ligas. El modelo está en el README,
  "Cómo verlo: los links de la liga y los de cada equipo".
  - **Backend.** `GET /leagues/matches/:id` manda los links de la ficha de cada
    equipo dentro de `home_team_details` y `away_team_details` (`stream_links` y
    `ticket_links`): el local los "en casa" y el visitante los "de visita".
    `PUT /manage/teams/:id` ya no escribe en ningún partido (se fueron
    `syncTeamLinksToMatches()`, `asArray` y `dedupe`), y los dos Excel guardan
    solo el link de su fila; `COLUMNAS_PARA_IMPORTAR` quedó en id y nombre.
  - **Frontend.** `linksDelPartido` y `botonesDeLinks` (`utils/matchDisplay.js`)
    arman los botones de la portada: liga, local y visitante, sin repetir, solo
    `http(s)`, y con su dueño al final ("· ONEFA") cuando son de dos o más. La
    ventana de "Editar partido" ya no sugiere los del equipo y sus campos dicen
    "de la liga"; la ficha del equipo dice que sus links salen solos en sus
    partidos.
  - **Decisiones**: también en los partidos ya jugados, porque congelarlos al
    terminar necesita saber cuándo terminó y ese estado no es confiable; sin
    migración, porque de la lista vieja no se sabe qué pegó la liga y qué copió
    el equipo, así que lo guardado se queda como de la liga; y ninguno esconde
    al otro.

  Al revisar los Excel salió que solo pedían que `new URL()` entendiera el link,
  y eso deja pasar `javascript:…`. Ahora piden `http(s)`, como la ventana, y lo
  que no cumple se deja vacío con un aviso en su fila. Probado en Chrome: el
  botón de la portada abre otra pestaña con `noopener` y ahí no corre como
  CFBAMX; el mismo link en la misma pestaña sí corre y alcanza la sesión.
  Ninguno de los 150 links de los 427 partidos publicados en producción es así.

  Verificado contra `desarrollo-local`: 907 unitarias (11 nuevas del frontend);
  `enlace-de-equipos.e2e.mjs` con 58 ok y 0 fallas, con dos secciones nuevas
  —10, la ficha del equipo y la liga no se pisan, también en un partido
  finalizado; 11, los dos Excel— que con el backend viejo dan 13 fallas;
  `predicciones.e2e.mjs` con 95 ok e `invites-roles.e2e.mjs` con 408, sin
  fallas. La consulta del partido, con el SQL exacto de HEAD y del árbol, en
  solo lectura sobre los 551 partidos publicados de la rama: idéntica salvo por
  las llaves nuevas. En el navegador, a 1280 y 360 px: partidos de ONEFA con el
  botón de la liga y el del equipo, uno de las suites con tres dueños y boletos,
  y las dos ventanas.

  En producción desde el 2026-12-03 (`5874bae`): CI verde, Vercel publica los
  textos nuevos de las dos ventanas y ya no la etiqueta vieja, y Render contestó
  con los links de cada equipo dentro del partido a los 58 s del push (antes no
  los traía). Con la API pública y la misma función de la página, en los 427
  partidos publicados: en ONEFA, de 309, 143 enseñan el botón de la liga, 212 el
  de algún equipo y 81 botones de dos dueños o más; en la LFA, 73 de 100 enseñan
  el de un equipo, y en 65 de ellos ese botón lleva a la portada de YouTube,
  que es el link que OSOS, MEXICAS y GALLOS NEGROS tienen en su ficha (`PD-53`).

- **El respaldo por nombre ya no lee `teams.league_id` (2026-12-02, cierra PD-19).**
  El pendiente decía cuatro archivos, y eran dos: `admin.js` nunca buscó equipos
  por nombre —usa la columna para decir "sin liga"— y `notifications.js` dejó de
  hacerlo el 2026-09-24, al rehacer la bandeja. Los dos que quedaban ahora
  resuelven al equipo como el calendario de un torneo: por el id del partido, y
  por nombre entre los miembros de la liga (`league_teams`) solo si el partido no
  lo trae.
  - **La cartelera de "Mi panel"** (`GET /board`) sacaba los logos buscando por
    nombre en la liga de la columna, así que un equipo independiente o invitado
    de otra liga salía sin logo. Además, el pendiente decía que era pública: pide
    sesión.
  - **Los links de un equipo hacia sus partidos** (`syncTeamLinksToMatches()`,
    al guardar su ficha) solo llegaban a los partidos de la liga de la columna,
    buscados por nombre. Un equipo independiente nunca los llevaba a ningún
    partido, y uno invitado no los llevaba a los de la otra liga. Ahora llegan a
    los partidos que la página del torneo le pinta al equipo, en la liga que
    sea. Que un equipo escriba en partidos de otra liga no es nuevo: uno ya
    entregado lo hacía en los de su liga.

  Verificado en solo lectura contra `desarrollo-local`, con el SQL exacto de
  HEAD y del árbol: la cartelera da los mismos logos en los 510 partidos, y con
  un logo inventado por equipo (en la rama casi ninguno tiene) aparecen 9
  partidos que antes no encontraban equipo y ahora encuentran el del id, y
  ninguno que cambie un equipo por otro. Los links, equipo por equipo: 298 de
  304 tocarían los mismos partidos con los mismos valores, y los otros 6 —de las
  suites, invitados a otra liga— llegan a esos mismos 9 partidos que antes no
  alcanzaban. Ninguno pierde un partido ni cambia un valor. 457 unitarias. No se
  corrió en producción ni con el endpoint completo: ninguna suite e2e mira la
  cartelera ni los links de un partido.

- **Las ramas viejas, borradas (2026-12-02, cierra PD-29).** En GitHub ya solo
  quedaba `main`: `panel-equipo-y-cuotas-del-club` se había borrado allá, y
  `git fetch --prune` quitó la copia local el mismo día. Las dos locales,
  `dia-del-partido` y `roles-de-organizacion`, no tenían ningún commit fuera de
  `main` y se borraron con `git branch -d`, que se niega si falta algo. De paso
  se midió otra vez PD-28, que sigue abierto: la medición de noviembre había
  copiado de septiembre "44 tablas y ~150 migraciones", y hoy son 59 y 276
  llamadas a `run()`. La regla 8 de CLAUDE.md también decía ~150.

- **Las dependencias con parche que no rompe, al día (2026-12-02, cierra PD-20).**
  El renglón hablaba de dos vulnerabilidades altas; al revisarlo, `npm audit`
  daba una crítica y tres altas en el backend, y tres altas en el frontend.
  `npm audit fix`, sin cambio mayor y sin tocar ningún `package.json`, subió en
  el backend `express` 4.22.3, `proxy-addr` 2.0.8, `body-parser` 1.20.9, `qs`
  6.16.2, `ip-address` 10.7.7 y las dos `brace-expansion` (Express y su `qs`
  salieron en una segunda pasada: npm arregla por tandas, y hay que volver a
  correrlo hasta que no cambie nada); y en el frontend `react-router` y
  `react-router-dom` 6.30.6, `nanoid` 3.3.20, `source-map-js` 1.3.0 y
  `browserslist` 4.29.6. La que de verdad pegaba era la de `body-parser`:
  cualquiera, sin sesión, podía tumbar el servidor con un cuerpo comprimido con
  bytes de sobra, y `express.json()` acepta cuerpos comprimidos. La crítica de
  `proxy-addr` no nos alcanzaba —falla al comparar subredes de confianza, y
  `server.js` confía en un número fijo de saltos—, pero llega con Express.

  Una trampa: el `node_modules` local del frontend decía en su índice
  (`node_modules/.package-lock.json`) tener ya las versiones corregidas, sin
  tenerlas. `npm ls` lo repetía y `npm audit fix` solo reescribió el lockfile.
  Producción sí construía con las viejas, porque Vercel y el CI instalan del
  lockfile; por eso se verificó después de un `npm ci`, como ellos.

  Verificado: 457 + 439 unitarias, la compilación, la sintaxis del backend, y
  contra `desarrollo-local` `recuperar-contrasena.e2e.mjs` (38/0; manda su
  propio `X-Forwarded-For`, así que pasa por `trust proxy` con el `proxy-addr`
  nuevo) e `invites-roles.e2e.mjs` (408/0), corridas otra vez después de la
  segunda pasada, y un login con el cuerpo en gzip que se sigue leyendo (401
  por credenciales, no 400). Lo que queda en `npm audit` —3 moderadas en el
  backend, todas de `uuid`, y en el frontend `vite` y `react-router`— está
  evaluado aviso por aviso en el README ("Vulnerabilidades de `npm audit`"), que
  además decía que la redirección abierta de `react-router` no era del modo
  declarativo, y sí lo es. Lo único que sí nos alcanza, un ReDoS sin parche en
  React Router 6, quedó como PD-52.

- **Un partido se enlaza solo con sus equipos (2026-12-02, cierra PD-34 y PD-50).**
  Un partido guarda el nombre de cada equipo en texto y su id, y sin los dos ids
  no cuenta en la tabla de posiciones, no hereda conferencia ni grupo, sale sin
  logos en el calendario del torneo y no tiene roster, pase de lista ni
  estadísticas. Dos caminos dejaban partidos así. El Excel del torneo encontraba
  a cada equipo y no guardaba su id, y "Publicar todos" solo cambiaba
  `is_draft` (PD-34, P1 desde el 2026-10-05). Y crear un equipo en la liga o
  inscribirlo en una rama no enlazaba los partidos que ya lo nombraban, mientras
  el botón que lo hacía a mano se había ido el 2026-09-03 y tres pantallas
  seguían mandando a buscarlo (PD-50). Salió al cargar ONEFA 2025, con los 10
  partidos de Borregos Tec Querétaro.

  Ahora una sola consulta decide qué equipo es un nombre —`equipoElegibleSql()`
  en `utils/enlaceDeEquipos.js`, con el orden que ya tenía `resolveTeamId()`:
  miembro de la liga, invitado al torneo y la columna vieja— y la usan los siete
  momentos (README, "Un partido y sus equipos"): crear y editar, los dos Excel,
  "Publicar todos" en la misma sentencia que publica, y crear, agregar, invitar o
  inscribir un equipo. Los cuatro últimos solo llenan lo que falta y vuelven a
  resolver cada partido, así que un equipo que no es elegible en un torneo no se
  enlaza ahí aunque se llame igual. De paso, el Excel de una categoría deja de
  buscar por `teams.league_id` a secas, y un equipo invitado de otra liga ya no
  entra en texto: los dos importadores salen de PD-19.

  Tres cosas a propósito: el botón **no regresa**, porque el único caso que
  queda —un nombre escrito distinto— tampoco lo resolvía, y su ruta muerta
  (`PATCH /leagues/:leagueId/roster/sync-matches`) se quitó con
  `api.syncRosterMatches`; las tres pantallas que lo mencionaban (estadísticas,
  pase de lista, captura por jugada) ahora dicen que se conecta editando el
  partido y eligiendo a sus equipos de la lista. **No hay script** para los
  partidos ya publicados sin ids, porque en las cuatro ligas públicas no hay
  ninguno: 0 de 427, leído con la API pública ese día. Y **renombrar un equipo no
  enlaza**: no se ha visto el caso.

  **Verificado:** antes de escribir el código, la consulta nueva en solo lectura
  contra `desarrollo-local` da el mismo equipo que la de antes en los 538 lados
  de partido que ya tenían id, el Excel encuentra lo mismo en los 458 pares de
  categoría y nombre, y ninguna categoría tiene dos equipos elegibles con el
  mismo nombre. 5 pruebas unitarias nuevas del orden y el número de parámetros
  del fragmento, que se pega dentro de otras sentencias (457 en el backend, 439
  en el frontend). Una suite nueva, `enlace-de-equipos.e2e.mjs`, recorre los
  siete momentos con un Excel de verdad y dos ligas que comparten nombres: 39 ok
  y 0 fallas, y contra el código de antes —`backend/src` en un `git stash`—
  marca 13 fallas, justo en los huecos, mientras crear, editar e invitar pasan
  igual con los dos. `predicciones.e2e.mjs` (95 ok, 0 fallas) cubre
  "Publicar" y "Publicar todos" con su evento `published`, e
  `invites-roles.e2e.mjs` (408 ok, 0 fallas) crea equipos en ligas con todos los
  roles. Sin abrir en el navegador: del lado del frontend solo cambió el texto de
  la ventana de estadísticas.

  **En producción** desde ese día (`458c8f8`): CI verde, Vercel desplegado, y
  Render contestó 404 en la ruta del botón (`PATCH /leagues/:leagueId/roster/sync-matches`)
  en cuanto terminó el CI; antes del push contestaba 401, y una ruta inventada, 404.
  Con la API pública, sin sesión, los 427 partidos publicados de las cuatro ligas
  siguen con sus dos equipos, igual que antes. Sin probar con una cuenta real en
  producción: ningún calendario ha entrado todavía por el Excel del torneo.

- **La tarjeta de un jugador sale en público solo si su roster lo es (2026-12-02,
  cierra PD-37).** Era P0 desde el 2026-10-17: `GET /players/:id/card` contestaba a
  cualquiera que hubiera estado en el roster de un torneo, sin mirar si la categoría
  publica su roster ni si la liga está publicada. Un jugador de un roster privado
  —como nacen todas las categorías, y como se recomienda dejar una de menores—
  tenía su tarjeta pública con nombre, número, posición y equipo, y como los ids
  son consecutivos, recorrerlos armaba el roster de cualquier equipo. La foto ya
  respetaba el interruptor; el resto no. El censo de solo lectura de ese día,
  autorizado por Alfredo, encontró en producción 3 filas de `players` y una sola
  tarjeta pública: la de un jugador de ONEFA, mayor de edad, de un roster privado.

  Las tres decisiones, de Alfredo con las recomendaciones de esa revisión (README,
  "Qué se publica de un roster, y qué no"): en público, 404 —el mismo de un jugador
  que no existe— si su roster de hoy no es público; cuenta el roster en el que
  juega hoy, todos si son varios, y si ya no juega en ninguno, el último que tuvo
  (`tarjetaEsPublica`, `utils/rosterVisibility.js`); y la sigue viendo, con su
  sesión, quien ve ese roster en su panel —la liga con `estructura`, el equipo que
  lo tiene o lo tuvo con `roster`, sus dueños por `owner_user_id` y el admin de la
  plataforma—. A esa persona la tarjeta le avisa que no es pública y no le ofrece
  la imagen para compartir: la respuesta trae `is_public`, y la pantalla pregunta
  por `false` para que, mientras Render termina de desplegar, una tarjeta pública
  no diga lo contrario. El enlace del nombre en el panel del roster se queda: quien
  lo ve ahí es quien puede abrirla.

  **Verificado:** 4 pruebas unitarias nuevas de la regla (452 en el backend, 439 en
  el frontend). `invites-roles.e2e.mjs` contra `desarrollo-local`, con 408 ok y 0
  fallas, 28 de ellas en su sección nueva (21b): con la liga sin publicar, 404 sin
  sesión, para un aficionado, el visor y el tesorero de la liga y el editor de
  roster de otro equipo; la ven el dueño y el administrador de la liga, el admin de
  la plataforma y el dueño de su equipo, con `is_public: false` y sin CURP ni fecha
  de nacimiento; publicada, la ve cualquiera; con la categoría sin roster público
  vuelve al 404; un jugador de una rama privada no sale aunque la liga se publique;
  y dado de baja conserva la tarjeta sin equipo, porque su último roster era
  público. En el navegador, con la tarjeta simulada y lo demás de la API pública en
  solo lectura: la pública con «Generar imagen» y sin aviso; la privada vista con
  sesión, con el aviso y sin el botón, y la petición lleva la sesión; la que no
  existe, «No encontramos este jugador»; y una respuesta sin el campo nuevo, como
  antes. A 1366 y 360 px, sin desplazamiento de lado.

  **En producción** desde ese día (`6bebca6`): CI verde, Vercel publica el aviso
  nuevo de la tarjeta, y Render contestó 404 —«Jugador no encontrado», el mismo de
  un jugador que no existe— a menos de un minuto del push, en la tarjeta de ONEFA
  que hasta ese momento contestaba 200 sin sesión (se buscó por la ruta pública,
  leyendo, antes del push). La API y la página de un partido siguieron contestando.
  Sin probar con una cuenta real en producción: lo que ve la liga con su sesión lo
  cubre la suite.

  **De paso, en esa revisión de los P0:** PD-38 sigue igual (producción contestó
  503 a recuperar la contraseña de un correo sin cuenta, antes de buscarla) y PD-03
  también (14 de las últimas 20 corridas del cron tardaron de 31 a 58 s); y el cron
  pasa ya cada 9 a 12 horas, no cada 4, anotado en PD-02.

- **«¿Quién gana?» y el premio se cierran a la hora del partido, como el backend
  (2026-12-02).** Salió al revisar los premios por acertar, y Alfredo pidió
  corregirlo. La pantalla decidía si se votaba preguntando "¿está programado?", y
  el backend con su candado, `MATCH_VOTING_CLOSED_SQL`: ya pasó su hora, o lo
  marcaron En vivo o Finalizado. En una categoría sin estado automático un partido
  sigue programado después de su hora hasta que alguien lo marca, y en ese rato la
  tarjeta del calendario y la página del partido ofrecían votar —el voto rebotaba
  con "Ya no se puede votar, el partido ya empezó"— y el premio decía "Si aciertas,
  te llega…" de una votación ya cerrada. Ahora las dos preguntan a
  `votacionAbierta` (`utils/matchStatus.js`), copia del candado, y una prueba
  compara su texto con el SQL del backend para que no se separen. El premio dice
  además su momento de en medio: con la votación cerrada y el partido sin
  terminar, "La votación ya cerró. A quien acierte le llega…", porque al corregir
  lo primero ese rato habría pasado a decir "Quien acertó lo recibió" de un partido
  que se está jugando —que es lo que ya decía en vivo—.

  **Verificado:** 6 pruebas nuevas (439 en el frontend, 448 en el backend, todas
  verdes), y con la regla vieja dos de ellas fallan. En el navegador, contra la API
  pública de producción en solo lectura, con la final de ONEFA (partido 943)
  simulada en cuatro momentos y un premio de mentira: antes de su hora, "¿Quién
  gana?" con sus tres botones y "Si aciertas"; programado una hora después de su
  hora sin estado automático, "Así votó la afición" sin botones y "La votación ya
  cerró"; en vivo, lo mismo; terminado, "para quien acertó". La tarjeta del
  calendario enseña el voto antes de la hora y ya no después. Sin backend propio
  y sin escrituras: la página solo intentó la revisión de avisos de siempre, que se
  bloqueó.

- **La imagen del ranking de predicciones, sobre la cancha de pie de la tabla
  (2026-12-02).** Lo pidió Alfredo: la imagen del ranking seguía con el estilo anterior
  —el fondo verde claro con rayas y una caja con la lista— y tenía que verse con
  coherencia a como quedó la imagen de la tabla de posiciones. Ahora es la misma cancha:
  end zones de color fijo, cada persona una franja de pasto con su línea de yarda, el
  lugar pintado sobre el pasto, ACIERTOS, FASE FINAL, % y PTS en columnas, con PTS
  resaltado, y abajo la fecha de corte, "Top 10 de 38 participantes" y cómo se reparten
  los puntos. El podio ya no va en amarillo y los nombres van en mayúsculas. Si alguien
  de la imagen no tiene nada calificado, sale una columna "Predicciones": es lo que
  decide su lugar, y su fila en pantalla lo dice.

  **Lo que se movió:** cómo se acomoda una tabla sobre la cancha —la letra de las cifras
  y de los nombres, los nombres en dos líneas, las columnas y la geometría— salió de
  `standingsShareCard.js` a `shareCardField.js` (`geometriaDeTabla()`, `acomodarTabla()`,
  `dibujarResaltado()`, `dibujarEtiquetas()` y `escribirCifras()`), para que las dos
  imágenes sean la misma tabla. Las columnas y las celdas del ranking salen de
  `utils/rankingFormat.js`, con 9 pruebas nuevas. `TournamentPage` le pasa al ranking el
  mismo encabezado que a la tabla, con la liga y el año, y el calendario por categoría
  le agrega la liga. La franja de la columna resaltada ya no pasa la banda: en el
  ranking PTS es la última columna, y con pocos renglones se salía de la cancha.

  **Verificada** con los dos rankings públicos de producción (ONEFA 2026 y PFL 2026),
  leídos en solo lectura, y con 11 casos alterados solo en memoria, en los dos formatos:
  un detector sobre `fillText` no encontró en las 26 imágenes nada recortado, encimado o
  fuera de la cancha. Por la página real, en el torneo y en el calendario por categoría,
  y la ventana en 360 px, sin errores ni escrituras a la API. La imagen de la tabla y la
  del bracket no se movieron: 38 imágenes de las 14 tablas públicas y sus brackets,
  iguales píxel por píxel contra el código anterior, con control viejo contra viejo y un
  control negativo que sí encuentra un solo píxel cambiado. En una corrida el bracket de
  la Nacional difirió solo en el logo de ONEFA recién decodificado; en cuatro corridas
  más salió idéntico, también sin el logo. 881 unitarias (448 + 433). Lo que encontró
  verla está en el README ("La imagen del ranking").

  En producción desde el 2026-12-02 (`d407a39`):
  - CI verde.
  - Vercel: el JS publicado trae los textos nuevos ("2 pts por acierto en fase final",
    "Quiniela «", PREDICCIONES, FASE FINAL) y ya no el de la imagen vieja, y la hoja se
    llama igual que la de la compilación revisada. Sin cambios en el backend.
  - En el sitio público, en un navegador limpio y solo con lecturas: la imagen del ranking
    de ONEFA en sus dos formatos, en el torneo ("ONEFA / LIGA MAYOR 2026") y en el
    calendario por categoría (sin año), con "Top 10 de 38 participantes" y el primer
    renglón 1 · CARMEN ARIAS · 110/145 · 10 · 76 · 120, y la ventana en 360 px sin
    deslizarse de lado; sin errores ni escrituras. La imagen de la tabla de la Nacional y
    la del bracket se siguen generando.
  - Sin probar en un teléfono real ni en Safari.

- **Un mensaje de CFBAMX a una persona, para el premio de quien ganó el ranking de
  predicciones de ONEFA 2026; construido y en producción el 2026-12-01.**
  Lo pidió Alfredo al terminar la temporada: que a la ganadora del ranking (120 puntos, uno
  más que el segundo lugar) le llegara un aviso que la felicitara, le dijera que se ganó los
  guantes que se prometieron y cuándo sale la publicación, y le diera un WhatsApp para
  recibirlos en su casa o en la paquetería que prefiera. La bandeja no tenía cómo:
  `notifications` solo guardaba avisos para una liga o un equipo, y a un aficionado solo le
  llegaban los que se calculan solos. Decisiones suyas: le llega solo a ella, y **nada lo
  manda solo** en otros torneos, porque cada premio y cada forma de contacto serán
  distintos; el aviso no nombra patrocinador, proveedor ni tienda. En el ranking hay dos
  cuentas con su nombre: se manda por número de cuenta.

  Lo que hay (README, "Un mensaje de CFBAMX a una persona"):
  - `notifications` acepta `recipient_type = 'user'`, con una migración al final de `db.js`.
  - La bandeja trae esos mensajes con `origin: 'platform'`: "PARA TI", de CFBAMX, con su
    ícono y un botón que solo puede llevar a WhatsApp o a una pantalla de la app.
  - Cuentan como nuevos por la marca, como los de organización.
  - Borrar una cuenta los borra.
  - El tipo `platform_message` está en el catálogo, con su tema "Mensajes de CFBAMX".
  - Se mandan con `backend/scripts/mandar-mensaje.mjs`, que simula por defecto, manda con
    `--apply` y quita con `--quitar`. La validación vive en `utils/mensajeDeCfbamx.js`.
  - El texto va en un `.json` fuera del repositorio, porque lleva datos de contacto.

  Verificado contra `desarrollo-local`:
  - 872 unitarias (448 + 424).
  - La migración, dentro de una transacción con `ROLLBACK`: entra `'user'`, siguen entrando
    `'league'` y `'team'`, no entra otro valor y no se movió nada.
  - `predicciones.e2e.mjs`, 95/0. Su sección 10, nueva, corre el script de verdad: simular,
    mandar, corregir sin duplicar, rechazar un `javascript:`, una cuenta dentro del archivo y
    una cuenta que no existe, quitar, y que borrar la cuenta se lleve su mensaje.
  - `invites-roles.e2e.mjs`, 380/0.
  - En el navegador, con la bandeja simulada: la tarjeta a 360, 390 y 1280 px sin desborde;
    el balón con 1, que se va al abrir la bandeja; el botón que abre WhatsApp en otra pestaña
    con el texto escrito; y la entrada en Panel Admin → Notificaciones.

  De paso se corrigió una cifra del README: decía que 27 de los 29 avisos salen *solo* por la
  bandeja, y 27 eran los que salen *por* ella. Ahora son 28 de 30.

  En producción desde el 2026-12-01 (`bfc05b7`):
  - CI verde.
  - Vercel: el despliegue del commit terminó, y el JS publicado trae "Para ti", el logo y
    `platform_message`.
  - Render: la base de producción, leída en solo lectura, ya tiene el CHECK con `'user'`,
    que solo cambia cuando arranca el código nuevo.
  - El ranking de ONEFA, idéntico en sus 38 filas (API pública).

  El aviso salió primero a la cuenta de Alfredo, como vista previa. Con su OK se mandó a la
  campeona y se quitó la vista previa. En producción queda un solo mensaje a una persona, el
  de ella (2026-12-01, 08:05 UTC), y su bandeja lo enseñará como nuevo: la abrió por última
  vez el 28 de noviembre.

  Lo que encontró el envío: el script imprimía las fechas corridas cinco horas. Leía
  `created_at` —TIMESTAMP sin zona, guardado en UTC— con la zona de esta máquina, y decía
  "13:00 UTC" de un aviso de las 08:00. Era solo lo que imprimía, no lo que guarda. Se
  corrigió con `AT TIME ZONE 'UTC'`, como lo hace la bandeja.

## Noviembre 2026

### Cambios

- **Agregar sin link desde el Panel Admin, y borrar una cuenta ya no vacía un equipo;
  construido y en producción el 2026-11-26. Cierra `PD-13`; `PD-51` nació y se cerró ese
  mismo día.**
  Lo pidió Alfredo: le mandó a alguien un link de dueño de PFL, la persona creó su cuenta
  sin usarlo, y en vez de pedirle que lo abriera quiso poder nombrarla desde su panel. El
  link no había fallado —registrarse desde él lo acepta en el mismo paso, y con "Ya tengo
  cuenta" le sigue sirviendo a quien se registró por otro lado—; lo que se quitó es tener
  que pedírselo. Se escribió primero en el README ("Sin link: el Panel Admin agrega a una
  cuenta que ya existe"), con una decisión suya: a un equipo que su liga todavía no
  entrega se entra **solo como dueño, y eso es la entrega**.

  Lo que hay: Panel Admin → Usuarios → "⋯" → "Agregar a una organización", una ventana que
  dice dónde está hoy la persona, busca entre todas las organizaciones y ofrece los roles
  de la elegida (`AdminAddMemberModal.jsx`); al terminar enseña los links sin usar de esa
  organización con "Cancelar" y un botón para avisarle por WhatsApp, porque la app no le
  avisa. En el backend, `GET /admin/users/:id/organizations` y `POST
  /admin/organizations/:id/members`, con las reglas puras en `utils/accesoSinLink.js`: solo
  el admin de la plataforma, ni a sí mismo ni a otro admin (en una tienda le saltaría el
  candado de su Mercado Pago), quien ya está no se toca, y la entrega escribe
  `owner_user_id` y la fila de dueño en una sola sentencia, como el link. Los avisos son los
  que ya existían —`org_admin_claimed` y `team_claimed`— con un texto que dice que no hubo
  link, y el catálogo los trae como variantes.

  Al revisar el rescate de `PD-13` salió **`PD-51` (P0)**: "Eliminar usuario" podía dejar
  vacío un equipo entregado —`organization_members` se borra en cascada—, y con eso su liga
  podía volver a entregárselo a sí misma y quedarse con el padrón. Ahora la cuenta del
  único dueño de un equipo no se borra (409 con el motivo), y si se borra la del principal
  el puesto pasa a otro dueño, para que la fila de la liga no lo vuelva a ver "Sin
  entregar". El diálogo decía que se borraban sus ligas y no es cierto; ahora dice lo que sí
  se va: sus predicciones, con su lugar en los rankings.

  Verificado contra `desarrollo-local`: 860 unitarias (16 nuevas del backend y 8 del
  frontend); `invites-roles.e2e.mjs` con 380 ok y 0 fallas, 58 de ellas nuevas (sección
  23). La primera corrida dio 2 fallas de la propia prueba, que esperaba el nombre del
  equipo como se tecleó y la app lo guarda en mayúsculas. En el navegador, con
  `.playwright-mcp/sin-link-escenario.mjs` (cuentas `@example.com` armadas por la API), a
  1280 y 360 px: agregar como dueño a una liga, cancelar el link sin usar desde "Listo", la
  entrega con su advertencia, el equipo apareciendo solo en Organizaciones y "Eliminar
  usuario" negándose con su motivo; de ahí salió darle barras de desplazamiento oscuras a la
  ventana.

  **Desplegado esa noche** a pedido de Alfredo ("commit y push a main"): `f078ab3`. CI verde;
  Vercel publicó la misma hoja del panel que la compilación revisada (`admin-Gb76wtbW.css`),
  todas las hojas con el mismo nombre y los textos nuevos en su JS; Render contestó 401 "No
  autenticado" en `GET /admin/users/:id/organizations` y `POST /admin/organizations/:id/members`
  a los 57 s del push, donde antes daba 404, y `/health` y el directorio público siguen
  igual. Sin migraciones: no hay columna nueva. Sin probar con la cuenta de Alfredo en
  producción ni en un teléfono real.

- **Compras en la vitrina: botón Comprar, carrito y Mercado Pago de cada tienda; construidas
  (2026-11-14) y en producción, apagadas (2026-11-15).** Lo pidió Alfredo el 2026-11-14: continuar con "comprar"
  y "carrito", que los premios habían dejado para la fase siguiente. Se definió primero en el
  README ("Compras en la vitrina"), con cuatro decisiones suyas —el **Mercado Pago de cada
  tienda**, para que el dinero le llegue directo y CFBAMX nunca lo toque; **sin comisión** por
  ahora, con su porcentaje en Panel Admin y en 0; **tres entregas**: recoger, envío a domicilio y
  entrega en un partido; y **se compra sin cuenta**, con la opción de crearla al comprar— y doce
  más listadas en el plan, que aprobó sin cambios. Como los premios, sale apagado: su botón vive
  en Panel Admin → Compras.

  Lo que hay: ocho tablas (`store_sales_settings`, `store_payment_accounts` con las llaves
  cifradas, `store_match_stands`, `store_orders`, `store_order_items`, `store_order_events`,
  `store_order_stock_moves` y `platform_settings`) y `products.size_stock`; los permisos `pedidos`
  (dueño y administrador) y `cobros` (solo un dueño de verdad, ni el admin de CFBAMX), con sus
  guardas; `utils/compras.js`, `utils/mercadoPago.js` (cinco llamadas con `fetch`, sin librería),
  `utils/ventas.js` y `utils/ajustesDePlataforma.js`; `routes/shop.js` y `routes/storeSales.js`.
  Crear un pedido y aprobar un pago son una sola sentencia cada uno; el estado de un pedido es la
  cuenta de sus renglones, que no se editan; las existencias bajan al aprobarse el pago, y dos
  pagos de la última pieza dejan "Sin existencias" para que la tienda decida. En pantalla: Comprar
  y la ventana del producto con sus tallas, el carrito con su barra abajo, la compra
  (`CheckoutPage`), la página del pedido con su link (`OrderPage`), Mis pedidos con su celda en
  Mi panel, las secciones Pedidos y Cobro y entrega del panel de la tienda, las existencias por
  talla en la ventana del producto y Panel Admin → Compras.

  Verificado contra `desarrollo-local` y un Mercado Pago de mentira (`tests/fakes/mercadoPago.mjs`):
  836 unitarias (33 nuevas del backend y 17 del frontend); la suite nueva `compras.e2e.mjs`, 133
  ok y 0 fallas; `premios.e2e.mjs` 101/0 e `invites-roles.e2e.mjs` 322/0. En el navegador, de 320
  a 1280 px: la vitrina, el carrito, la compra sin cuenta y con una cuenta creada al comprar (que
  regresa a la compra con el carrito), las tres entregas; pagar con tarjeta, OXXO pendiente,
  rechazado, regresar sin pagar, Mercado Pago caído y dos personas pagando la última pieza; Mis
  pedidos; el panel de la tienda (marcar enviado y entregado, cancelar y reembolsar, desconectar
  y conectar su Mercado Pago con el permiso negado y aprobado) y Panel Admin → Compras. La sesión
  se cortó por el límite de 5 horas a media revisión en el navegador; la siguiente la terminó,
  limpió el escenario que había quedado prendido en la rama y encontró cuatro fallas, ya
  arregladas: **el carrito no se vaciaba** cuando Mercado Pago no abría (se guardaba dentro del
  `setState`, y React tira las actualizaciones de la página que se desmonta); **el menú "⋯" de la
  ventana de un pedido se abría detrás de ella** (`z-index` 40 contra 50), así que la tienda no
  podía cancelar desde su panel; esa ventana **se deslizaba de lado** a 390 px; y un pedido de una
  conexión de Mercado Pago anterior ofrecía un **"Pagar" que siempre fallaba** (ahora dice por qué
  y ofrece hacerlo de nuevo, `pay_blocked`). Salió **PD-48** (P2). Sin probar con el Mercado Pago
  de verdad ni en un teléfono real: eso, las revisiones fiscal y legal, y los textos de los
  Términos y del Aviso de Privacidad son "Antes de prenderlo".

  **Desplegado el 2026-11-15 (`a91e22e`), apagado.** CI verde. Vercel publicó a los 129 s del
  push las tres hojas nuevas (`shop-BM8Vwpvg.css`, `admin-ATAL38pL.css` y
  `StorePanel-DT_5kukS.css`) con los mismos nombres que la compilación revisada, la hoja principal
  sin cambios y los textos nuevos en el JS. Render contestó `{"enabled":false}` en `/shop/status`
  a los 156 s —sin las variables de Mercado Pago en Render las compras no existen, aunque se
  apriete el botón—, 404 en la tienda y en un pedido, y 401 sin sesión en el panel de la tienda,
  Mis pedidos y Panel Admin → Compras. Los productos públicos ya traen `size_stock` (vacío en los
  tres de Deportes Cancún): la migración corrió, y todo lo demás de cada producto quedó igual que
  en una foto tomada justo antes del push. En el sitio público, la vitrina de Deportes Cancún
  sale letra por letra igual que antes, en escritorio y en celular, sin "Comprar" ni carrito y sin
  una sola escritura a la API; deja en la consola el 404 de `/shop/stores/:id` (PD-49). Con las
  compras apagadas, lo único nuevo que ve una tienda es la casilla opcional de existencias por
  talla en la ventana de un producto. Sin probar con la cuenta de Alfredo en producción ni en un
  teléfono real.

- **Premios por acertar: construido, y apagado hasta la revisión legal (2026-11-12); su
  interruptor, un botón del Panel Admin (2026-11-13).** Lo
  pidió Alfredo el 2026-11-11: que quien acierte un partido reciba un premio con su aviso del
  resultado, y que una tienda verificada pueda ponerle a un partido un descuento en un producto
  de su vitrina; el carrito y la pasarela quedan para la fase siguiente. Se definió primero en
  el README ("Premios por acertar"), con cuatro decisiones suyas —el ganador cobra con un código
  que la tienda revisa en su panel; el premio se anuncia en la página del partido; sin candado
  contra varias cuentas por ahora; sale apagado— y las demás listadas en el plan para ajustar.
  Hasta ese día los premios estaban en el "Fuera de esta versión" de las predicciones porque
  "cambiaría el marco legal de la función": por eso todo vive detrás de un interruptor, y sale
  apagado. Nació como la variable `PREDICTION_PRIZES` de Render y terminó como un botón (abajo).

  Lo que hay: dos tablas (`prediction_prizes`, con la copia del producto prometido, y
  `prediction_prize_redemptions`, el canje); el permiso `premios` de dueño y administrador de
  una tienda, con su guarda (`storePrizesRequired`); `puedePremiar` (tienda publicada y
  verificada, como un medio para transmitir); `utils/premios.js` (el código `CFB-<premio>-<6>`
  con un HMAC por premio, leerlo como venga tecleado, la vigencia en días desde que terminó el
  partido, los estados) y `routes/prizes.js`. Quién gana no se guarda: es la misma pregunta que
  reparte los puntos, así que corregir un marcador mueve el premio, y lo ya cobrado se queda. El
  premio va dentro del aviso del resultado (`data.prizes`), no es un aviso nuevo. En pantalla:
  el bloque debajo de "¿Quién gana?" (`MatchPrizes.jsx`), el premio en la tarjeta del aviso,
  "Mis premios" (`/premios`) con su celda en Mi panel, la sección Premios del panel de una tienda
  (cobrar un código, la tabla y "Poner un premio" con su vista previa) y una segunda tarjeta en
  el catálogo del Panel Admin. De paso, el candado del voto salió de `routes/predictions.js` a
  `MATCH_VOTING_CLOSED_SQL` (`utils/scoring.js`), porque es el mismo que cierra un premio, y las
  columnas de un partido del panel de un medio a `utils/partidoDelPanel.js`, porque la tienda
  las pinta igual.

  **El interruptor es un botón del Panel Admin (2026-11-13).** Al leer el resumen, Alfredo
  entendió "interruptor" como un botón de su panel y lo pidió así; la sesión se cortó a la mitad
  por el límite semanal y se terminó al día siguiente. La variable se fue: el estado vive en
  `platform_switches` —una fila por cambio, con quién y cuándo, y el estado es la última; sin
  filas, apagado— y solo lo leen y lo escriben `utils/interruptores.js` y dos rutas del Panel
  Admin (`GET /admin/switches`, `PUT /admin/switches/:key`). La sección nueva **Panel Admin →
  Premios** tiene el botón con su ventana de confirmar, el estado y desde cuándo, cuántos premios
  hay puestos y cuántas tiendas pueden ponerlos, qué cambia en cada posición, quién lo movió y, en
  amarillo mientras están apagados, lo que falta para prenderlos; la barra lateral lleva un punto
  verde mientras están prendidos. Una prueba unitaria compara la clave en el esquema, en el backend
  y en el panel, y falla si alguien vuelve a leer la variable.

  Verificado contra `desarrollo-local`: 786 unitarias (30 nuevas del backend y 23 del
  frontend); la suite nueva `premios.e2e.mjs`, 101 ok y 0 fallas (qué no se puede premiar,
  poner, retirar y volver a poner, quién entra, el premio solo en el aviso de quien acertó, el
  código que la tienda cobra una vez —también con dos cobros al mismo tiempo—, el marcador
  corregido, el vencido, la tienda que pierde la verificación, y el botón: solo el admin lo mueve,
  apagados no hay premios en ningún lado, prendidos vuelven sin haber borrado nada, y la suite lo
  deja como lo encontró); `predicciones.e2e.mjs` 76/0 e `invites-roles.e2e.mjs` 322/0, iguales
  que antes, corridas otra vez el 2026-11-13. En el navegador, con un escenario armado por
  la API (cuentas `@example.com`) contra el backend del 4100: la página del partido abierta, con
  dos premios y sin premio; el aviso con un premio vigente y uno usado; "Mis premios" en sus tres
  tramos; la celda de Mi panel; la tienda cobrando el código de la aficionada (vale, ya se usó,
  uno inventado), poniendo un premio y retirándolo, y uno en juego que ya no ofrece retirarse; y
  el catálogo del Panel Admin. Todo en 1280 y 360 px sin desplazamiento de lado, y otra vez con
  el interruptor apagado: sin sección, sin bloque, sin premios en el aviso y "Mis premios" que
  dice que todavía no están disponibles. El botón, el 2026-11-13, contra el mismo backend:
  prenderlos y apagarlos desde la sección, con la página del partido y la sección Premios de una
  tienda —en otra sesión, con su dueña— apareciendo y desapareciendo; en 320, 360, 390, 768 y
  1280 px; y simulados en el navegador, el panel sin historial, una cuenta borrada en el
  historial, sin tiendas verificadas, el error al leerlo y el error al moverlo.

  Al probarlo se arreglaron seis cosas antes de entregarlo: un código con un carácter de menos
  se leía como el de otro premio (ahora los guiones dicen dónde acaba el número); en el teléfono,
  la línea de la tienda en la página del partido se partía en tres renglones; el campo para
  cobrar un código salía blanco sobre el panel negro; "Elige el partido" se quedaba en pantalla
  con el partido ya elegido; en el teléfono, la ventana "Poner un premio" dejaba los equipos en
  una letra; y el catálogo enseñaba la variante con premio como un renglón idéntico a la muestra
  (ahora es una tarjeta). Al probar el botón, dos más: en "Qué cambia", la etiqueta de la caja de
  ahora salía más tenue que la de la otra, y a 320 px dos etiquetas del marcador se cortaban.
  `CLAUDE.md` decía 47 tablas y 24 guardas: ya iba atrasado, y con esto son 51 y 26.

  **Desplegado el 2026-11-13 (`22e5b3b`), apagado.** CI verde; Vercel sirve la sección con la
  misma hoja que la compilación revisada (`admin-CEXXgS-0.css`) y los textos nuevos en el JS
  publicado; Render contestó `{"enabled":false}` en `/prizes/status` a los 52 s del push —con
  eso, la tabla del interruptor ya existe y está sin filas— y 401 en `/admin/switches` sin
  sesión; en el sitio público, la página de un partido de ONEFA pidió sus premios (`[]`) y no
  enseñó nada, sin errores; y el ranking de ONEFA quedó idéntico en sus 38 filas contra una foto
  tomada justo antes del push. Sin probar con la cuenta de Alfredo en producción ni en un
  teléfono real. Para prenderlo falta lo de "Antes de prenderlo" en el README —la revisión legal
  y la sección de los Términos— y después, el botón.

- **Panel Admin → Notificaciones: el catálogo de todo lo que la app avisa (2026-11-09).** Lo
  pidió Alfredo para ver qué notificaciones tiene el programa, no para recibirlas, y así no
  crear avisos repetidos. Es una sección nueva del panel con los 29 avisos que existen: 19 que
  se guardan para una liga o un equipo, 8 que se calculan al abrir la bandeja (lo que sigues y
  tus predicciones) y 2 correos. Por tema, con lo que dice cada uno, cuándo sale, a quién le
  llega y quién de adentro lo ve, y cuántos salieron en 30 días; "Ver" lo enseña con la misma
  tarjeta de "Mis notificaciones", las reglas que ya evitan que se repita y su versión de push.
  Lo escrito a mano vive en `utils/catalogoDeAvisos.js` del backend (`GET
  /api/admin/notifications`); quién lo ve sale de los permisos, los conteos de la base y el
  estado de cada canal de sus interruptores. Una prueba nueva lee el código y no deja pasar un
  aviso que no esté en el catálogo, uno del catálogo que ya nadie mande, ni un texto que cambió
  en un lado y no en el otro; de paso exige que cada aviso de la bandeja tenga su ícono, que
  antes nada pedía. Para compartirlos, la tarjeta de la bandeja pasó a
  `components/NotificationCard.jsx` y `TYPE_META` a `utils/misNotificaciones.js`.

  Verificado: 733 unitarias (20 nuevas); las cuatro consultas del endpoint, tal cual están en
  `routes/admin.js`, contra `desarrollo-local` en sesión de solo lectura (~0.6 s, ningún tipo
  desconocido); la prueba del catálogo con dos controles (un tipo y un texto cambiados a
  propósito la hacen fallar); la tarjeta de la bandeja antes y después del cambio, con 14 avisos
  de todos los tipos y estados, con el HTML idéntico; y en el navegador con datos simulados
  —sin sesión, sin backend, 0 peticiones escapadas, 0 errores— en diez anchos de 1440 a 320 px,
  más filtros, búsqueda, "Ver" con teclado y los casos de error, ruta vieja (404) y tipo
  desconocido. Al probarlo se arreglaron tres cosas antes de entregarlo: la columna "Canal"
  dejaba los nombres cortados a 1280 px (se quitó, y el canal se dice solo cuando no es la
  bandeja), los nombres se cortaban a 1024 y 320 px (ahora bajan de renglón), y "Ver" abría
  desplazado hasta el final porque el foco caía en "Cerrar".

  Salieron dos pendientes: PD-47 (P2, cancelar un cargo llega como "Pago registrado") y una
  quinta falla en la lista de PD-02 (el push de "Marcador final" sale con el marcador parcial).

- **Las imágenes para compartir se abren en una ventana (2026-11-09).** Lo pidió
  Alfredo: "Generar imagen" de la tabla de posiciones abría la vista previa dentro de la
  tabla, junto a su nombre, y empujaba hacia abajo la tabla y todo lo que seguía. Ahora
  se abre encima, en la misma ventana que la imagen de un partido (`Modal`), y el botón
  se queda en su lugar; si el dibujo falla, dice "No se pudo generar, reintentar", como
  antes. Después pidió lo mismo para las otras tres que lo hacían: el bracket de los
  playoffs, el ranking de predicciones (también el de una quiniela) y la tarjeta de un
  jugador. Al medirlas en celulares salió que la ventana se deslizaba de lado a 320 px:
  la imagen medía 260 px fijos y los tres botones no bajaban de renglón. Ahora, en las
  cinco, la imagen se encoge con la ventana y los botones bajan; de 412 px para arriba
  se ven igual que antes. Se borró `.bracket-image-panel`, que ya nadie usa.

  La tarjeta de un jugador traía además dos diferencias con las otras cuatro, que se
  igualaron: "Descargar" soltaba el archivo en cuanto lo pedía —lo que, según las otras,
  hace que algunos navegadores cancelen la descarga sin avisar—, y "Compartir" no hacía
  nada cuando el navegador rechaza el panel sin mostrarlo (Brave): ahora descarga la
  imagen en ese caso, y no se puede apretar dos veces mientras comparte.

  Verificado en el navegador con los datos públicos de producción, en solo lectura (lo
  único que intentó escribir fue el registro de visitas, y se bloqueó); la quiniela, su
  sesión y el jugador, inventados. Lo de abajo de cada botón se midió antes, durante y
  después de la ventana: con el código anterior bajaba entre 381 y 427 px en el bracket,
  el ranking, la quiniela y la tarjeta (y 440 la tabla, en el sitio público), y con el
  nuevo no se mueve en ninguna, en escritorio y en celular. En esas cinco la ventana
  cabe en la pantalla, cambia a historia, descarga con su nombre y se cierra con
  "Cerrar" y con un clic afuera; con un error forzado queda el botón de reintentar, sin
  ventana. A 320 y 360 px nada se sale de lado en las seis vistas —con la del partido,
  que ya era ventana—, y una sonda de 400 px sí se detecta. 364 unitarias del frontend
  y la compilación, en verde. **Compartir** no se ejercitó: abre el panel nativo del
  sistema.

- **Partidos nuevos para predecir, en "Mis notificaciones" (2026-11-09).** Lo pidió
  Alfredo: la noche del 7 de noviembre agregó seis partidos de playoffs y semifinales a
  ONEFA, y quien predice ahí no se enteraba. Medido en la API pública dos días después: de
  las 38 personas del concurso, 37 no habían votado ninguno. El recordatorio de "te falta
  votar" no los cubría —cinco no tienen fecha, y él se ancla en la hora de los partidos—, y
  el sexto salía dentro del recordatorio de PLAYOFFS fechado el 5 de noviembre, tres días
  antes de existir. Ahora, cuando aparecen partidos en un calendario donde ya votaste,
  llega un aviso (`prediction_new_matches`): uno por tanda (los que llegan con menos de 3
  horas entre uno y otro), solo de lo que apareció después de tu primer voto ahí, contando
  lo que todavía puedes votar —sin fecha también—, y se quita solo cuando ya no queda nada.
  Lleva a la jornada del primero que te falta. Se calcula al leer, como los otros tres.

  Para saber cuándo apareció un borrador que se publicó después, "Publicar" y "Publicar
  todos" dejan un evento `published` en `match_events` (el CHECK se rehace al final de
  `db.js`; "Publicar todos" lo escribe en la misma sentencia que publica, con un CTE). Y el
  recordatorio ya no cuenta un partido que apareció después de su hora cuando el aviso nuevo
  ya lo anuncia; si llegó antes de tu primer voto en ese calendario, se queda, porque ningún
  otro aviso lo diría. Detalle en el README, "Partidos nuevos para predecir".

  Verificado: 8 unitarias nuevas en el backend (349) y 3 en el frontend (364), una con los
  ids y las horas reales de ONEFA, con controles: sin el ajuste al recordatorio fallan
  exactamente las dos que lo cubren, y con la primera versión del ajuste falla la del hueco
  que encontró la suite (quien empezó a votar después de que apareció un partido se quedaba
  sin ningún aviso de él). La consulta, en solo lectura contra `desarrollo-local`: las
  columnas de antes salen idénticas en 3 usuarios (133 partidos cada uno), y `appeared_at`
  es la hora de captura en los 266 partidos, en ~50 ms. La función, con los 151 partidos
  de ONEFA de la API pública: quien votó todo menos lo nuevo recibe un aviso con los seis
  (PLAYOFFS 4, SEMIFINAL 2), fechado el 7 a las 23:57, y ya no el recordatorio del 5; quien
  ya los votó, o empezó a votar después, nada. `predicciones.e2e.mjs` con 76 ok y 0
  fallas, 20 de ellas nuevas (sección 9: la tanda, el balón que se vuelve a prender cuando
  la tanda crece, el aviso que baja y se quita, un borrador que se publica 40 días después
  de capturado, y "Publicar todos" con su evento), dos corridas seguidas; e
  `invites-roles.e2e.mjs` con 322 ok y 0 fallas. En el navegador, con la bandeja simulada
  y lo demás de la API pública en solo lectura: las cinco formas del texto en 1280 y 360 px,
  sin nada desbordado, y "Votar →" abre la jornada PLAYOFF del calendario de ONEFA; 0
  errores en consola y ninguna escritura a la API.

  Desplegado ese día (`f87b910`): CI verde y Vercel lo sirvió, con el texto, el tipo y la
  tarjeta del aviso en los archivos publicados y la hoja de estilos sin cambios
  (`index-BNLOkVLf.css`, el mismo nombre con hash). Render no le reporta sus despliegues a
  GitHub y este cambio no toca ninguna ruta pública: con permiso de Alfredo, una consulta
  de solo lectura a la base de producción encontró la migración aplicada (el CHECK de
  `match_events` ya acepta `published`), y esa migración solo corre al arrancar el código
  nuevo. El ranking de ONEFA salió idéntico antes y después en sus 38 filas, con control
  negativo. En el sitio público, con la bandeja simulada en la ventana y un candado sobre
  la API, la tarjeta sale en celular y en escritorio, y "Votar →" abre la jornada PLAYOFF
  con PUMAS UNAM CU vs BURROS BLANCOS IPN, sin errores y sin una sola escritura. Sigue sin
  probarse con una cuenta real y en un teléfono real.

- **El panel de un medio, con las piezas del panel de una tienda (2026-11-08).** Lo
  pidió Alfredo: había que profesionalizar el panel de trabajo de los medios. Era el
  formulario de "Editar organización" con un aviso arriba, y nada de lo que un medio hace
  en CFBAMX tenía lugar en él: para saber en qué partidos estaba, ponerle el link a uno o
  quitarse, había que encontrar cada partido en el calendario. `GET
  /broadcasts/organization/:id` existía "para su panel" desde que nacieron las
  transmisiones, y ninguna pantalla lo leía. Ahora es `/panel/medio/:id`, con la barra
  lateral en verde noche (su logo, "Medio · " con tu rol y si puede transmitir) y cinco
  secciones: **Resumen** (lo que te toca, tus próximas transmisiones y lo que se juega
  pronto y no transmites), **Transmisiones** (una tabla en tramos —en vivo, próximas,
  transmitidas— con "Editar link" a la vista y lo demás en "⋯", y dejar de transmitir con
  confirmación), **Partidos** (lo que se juega en las ligas públicas, por día, con
  "Transmitir"), **Perfil** y **Staff**. Lo que le toca va en amarillo: una transmisión
  por venir sin link, y lo que le falta a su ficha para que lo sigan. Detalle en el
  README, "El panel de un medio".

  En el backend, dos lecturas: la lista del medio trae ahora lo que el panel enseña de
  cada partido (escudos, marcador, fecha y su zona, liga, torneo, ronda, sede), y
  `/organization/:id/upcoming` trae lo que se juega de hace 12 horas a 14 días, más los
  playoffs sin fecha de una temporada viva, que es como ONEFA cargó sus cuartos y
  semifinales. De paso se cerró un hueco: `POST /broadcasts` aceptaba el id de un
  borrador, y la lista del medio devolvía sus equipos y su fecha. Nadie lo usó —en la API
  pública no había ninguna transmisión fuera de los partidos públicos, revisados los 711
  ids que no salen en el sitemap—, y ahora un borrador da 404, como su página, y sale de
  las dos listas al leer, sin borrar la fila. El aviso a la liga dice que el medio "se
  sumó a transmitir", porque desde el panel se suma sin link y lo pone después. Un medio
  que no puede transmitir ve lo que se juega con el botón apagado y la razón, y si lo
  ocultaron o le quitaron la verificación, sus links no se cambian ni van en amarillo,
  pero quitarse sí puede. "Mi panel", la barra de logos, la página de un medio que
  administras y los enlaces viejos (`?edit=1`) llevan al panel.

  Verificado: las dos consultas en solo lectura contra `desarrollo-local`, sin filas
  repetidas por los JOIN, y la cartelera con el reloj puesto en la copia de septiembre (24
  y 34 partidos de ONEFA, uno en vivo, todos con escudos). `invites-roles.e2e.mjs` con 322
  ok y 0 fallas, 31 de ellas nuevas (sección 22): quién ve cada lista, lo que sale y lo que
  no (liga privada, borrador, terminado, sin fecha, a más de 14 días), sumarse sin link y
  ponérselo después
  sin un segundo aviso, el borrador que sale y vuelve con su link, y el medio sin
  verificar. En el navegador sin backend ni cuenta: ESPN Mx con sus 9 transmisiones y los
  9 partidos por jugar de la API pública de producción, leídos en solo lectura, y nueve
  escenarios armados en la memoria de la ventana (una semana con partidos en vivo, sin
  verificar, ficha a medias, muchos partidos, vacío, cargando, un 500 y el backend de
  antes). 48 comprobaciones de los botones y las rutas, leyendo lo que la página manda; las
  cinco secciones en 10 anchos de 1440 a 320 px, sin nada fuera de la pantalla, sin
  desplazamiento de lado y sin nombres reales cortados (el detector, con control
  positivo). 702 unitarias, 19 de ellas nuevas en `mediaPanel.test.mjs`. Sin probar con
  una cuenta real ni en un teléfono real.

  Desplegado el 2026-11-09 (`cb1aa9c`): CI verde y Vercel lo sirvió, con las seis hojas
  idénticas a las de la compilación revisada (el mismo nombre con hash, la del panel y la
  del calendario de una liga incluidas), y el JS publicado ya trae el panel y la llamada a
  `/upcoming`. Render contestó la ruta nueva en el cuarto intento: 401 sin sesión, donde
  antes daba 404. En el sitio público, con la sesión simulada en la ventana y las lecturas
  públicas yendo a la API real sin sesión: el panel de ESPN Mx con sus 9 transmisiones y
  los 9 partidos por jugar de ONEFA y PFL, sus cinco secciones, "Transmitir" en uno de
  Partidos (contestado en memoria), "Mi panel" y el `?edit=1` de antes llevando al panel,
  y Resumen, Transmisiones y Partidos en tamaño de celular sin desplazamiento de lado.
  Ninguna escritura salió a la API; los dos 401 de la consola son de "Mi panel", que
  pide lo suyo con la sesión simulada.

- **El calendario de una rama ya no pierde ancho en una columna fantasma (2026-11-08).**
  En el panel de una liga, con un lienzo de 980 px o menos, la columna Sede se escondía
  con `display: none`, pero el encabezado de cada jornada seguía abarcando cinco columnas,
  y la que sobraba se comía el ancho: a 1024 px el partido quedaba en 163 px de 715. Ahora
  la sede se pliega a cero (`league.css`) y el partido mide 325; de 1440 a 800 px las
  celdas suman lo que mide la tabla, y en el teléfono no cambió nada. Salió al probar el
  panel de un medio, que había copiado la regla y tenía lo mismo. Medido en el navegador
  con la liga inventada del arnés del panel de una liga, sin tocar ninguna base.

- **Quien administra una liga sin publicar ya ve su página (2026-11-08).** "Ver mi
  página", en el Perfil del panel de una liga, le contestaba "No encontramos esta liga"
  a su propio dueño mientras CFBAMX no la publicara: justo quien la está armando para
  pedir que la publiquen no podía ver cómo iba a quedar, ni sacar la imagen de su tabla.
  Lo pidió Alfredo como una "vista previa completamente funcional".

  No es una pantalla aparte: las ocho lecturas públicas que preguntaban
  `leagues.is_public` —la liga, sus equipos, sus sedes, el torneo, la tabla, el bracket,
  el contexto de un partido y el roster público— ahora preguntan "¿es pública, o la
  administras?" (`puedeVerLiga`, en `utils/orgMembers.js`) y llevan `optionalAuth`, el
  modelo que ya tenía una organización privada. Por eso funciona todo lo de la página
  pública sin tocarlo, y lo que ve quien la administra es lo que va a ver el público. La
  administran el dueño y el administrador (el permiso `perfil`, el de la sección donde
  vive el botón) y el admin de la plataforma; el visor y el tesorero, no. A los demás, el
  mismo 404 de siempre. Las respuestas que salen por ahí traen `preview: true`, y la
  página de la liga, la de un torneo, la de un roster y la de un partido (cuando trae algo
  que el público no ve) ponen el aviso "Vista previa": sin él, quien la administra
  mandaría un link que a los demás les dice "No encontramos esta liga". La sesión va en
  la petición y no en las dependencias de las pantallas: entrar para votar en el
  calendario no recarga el torneo. En la vista previa, "Antes se enfrentaron" cuenta
  también los partidos de la misma liga, que son los que el público verá cuando se
  publique. Detalle en el README, "La vista previa de una liga sin publicar".

  Verificado contra `desarrollo-local`: `invites-roles.e2e.mjs` con 291 ok y 0 fallas, 40
  de ellas nuevas (sección 21), rol por rol, más la liga publicada y vuelta a ocultar como
  control. La API pública sin sesión se fotografió antes y después del cambio: 930
  respuestas de las 4 ligas públicas, con todos sus partidos, y de 98 privadas, sin una
  sola diferencia y con `preview` en false las 440 veces que sale; un control alterado a
  propósito sí salió. En el navegador, como dueño, de "Ver mi página" a la página, el
  torneo, la tabla con su imagen, el partido con su imagen y el roster, con el aviso en los
  cuatro y en 360 px; como visor y sin sesión, "No encontramos esta liga". 683 unitarias.

  Desplegado ese día (`9f08187`): CI verde y Vercel lo sirvió, con la hoja idéntica a la
  de la compilación revisada (el mismo nombre con hash) y los estilos del aviso adentro.
  Render ya contesta el campo nuevo: `preview: false` en la página, el torneo y el
  contexto de un partido de las 4 ligas públicas, con sus tablas en 200 y una liga que no
  existe en 404. En el sitio público, en un navegador limpio y sin sesión, ONEFA, su
  torneo y un partido salen sin aviso y sin errores, y sin una sola escritura a la API.
  Sigue sin probarse en producción con la cuenta de una liga sin publicar, y en un
  teléfono real.

- **"Antes se enfrentaron" ya no empieza con coma (2026-11-08).** Un partido anterior
  de una categoría sin torneo, el modelo viejo, decía ", Jornada 3". Salió al probar la
  vista previa, en la misma pantalla. La línea se arma en `detalleDelEnfrentamiento`
  (`utils/matchCompare.js`), con su prueba: la coma va solo entre dos cosas que existen.

- **La página de una tienda ya no le dice al público su plan (2026-11-08, cierra
  PD-46).** `GET /organizations/:id` respondía la fila entera: quien abriera las
  herramientas del navegador en una vitrina veía si la tienda pagaba el Pro y hasta
  cuándo, el número que CFBAMX le cargó y el id de Meta del bot. No le pasó a nadie
  —Deportes Cancún, la única publicada, está en plan gratuito—, pero la ficha ya decía
  que eso no era público. Ahora la respuesta se arma con dos listas cerradas
  (`organizacionParaQuienLaVe`): al público, quién es y su ficha; a quien la
  administra y al admin, además si está publicada, el plan, su vencimiento y el
  número; el id de Meta, a nadie por aquí. Una columna nueva no sale hasta que se
  agrega a propósito.

  No bastaba con quitar columnas: la vitrina leía el plan para decidir el botón
  "Consultar por WhatsApp". Ahora lo decide el backend y manda solo el número, en
  `storefront_whatsapp`, cuando el botón sale (regla 6: backend y frontend en el mismo
  cambio). La regla del plan vigente (`planProVigente`) es una sola para la vitrina y
  para el webhook del bot, que tenía su propia copia. El `PUT` y el `POST` responden
  con la misma forma, porque el panel de la tienda reemplaza con eso lo que tenía.
  Detalle en el README, "Lo que enseña su página".

  Verificado: 682 unitarias (7 nuevas en el backend, 1 en el frontend), y
  `invites-roles.e2e.mjs` contra `desarrollo-local` con 251 ok y 0 fallas, 13 de ellas
  nuevas (sección 18b): una tienda con el Pro y su número vista por el público, por
  alguien con sesión que no la administra, por su dueño y por el admin; editar el
  perfil; y el Pro vencido. En el navegador, con el arnés del panel de una tienda
  contestando con la función real del backend: el Perfil y la vitrina, con y sin
  sesión, en plan gratuito, Pro y Pro vencido —el botón sale solo en Pro, y sin sesión
  la página no recibe ni el plan ni si está publicada— y guardar el perfil con el Pro
  no apaga el botón. Sin probar con una cuenta real.

- **El panel de una tienda, con las piezas del panel de una liga (2026-11-08).** Lo
  pidió Alfredo: el panel de trabajo de una tienda era muy básico y tenía que verse
  profesional. Eran dos páginas sueltas sobre la cancha: "Editar organización", un
  formulario largo con un botón "📦 Administrar inventario", e "Inventario", con el
  formulario de alta siempre abierto arriba y los productos en tarjetas con tres
  botones cada una y un `window.confirm` para borrar. Ahora es `/panel/tienda/:id`,
  con la barra lateral en verde noche (el logo de la tienda sobre blanco, su rol y si
  es pública) y cuatro secciones en el lienzo negro: **Resumen** (en venta, en tu
  vitrina, existencias, agotados; lo que te toca; lo último que se cambió; los
  primeros productos de tu vitrina y si lleva el botón de WhatsApp), **Productos**
  (las celdas filtran una tabla con búsqueda y páginas; "Editar" a la vista y lo demás
  en "⋯"), **Perfil** (quién la ve, lo que publica, el plan y el botón de WhatsApp,
  con "Editar perfil" en una ventana) y **Staff**, que una tienda no tenía aunque sus
  roles existen desde septiembre. Alta y edición de un producto enseñan al lado su
  tarjeta tal como sale en la vitrina. Detalle en el README, "El panel de una tienda".

  Lo que se movió para eso: el formulario del perfil salió a
  `OrganizationProfileForm.jsx`, y un medio lo sigue viendo en su página, sin los
  emojis de sus etiquetas y con el error junto al botón; la regla del botón de
  WhatsApp vive en `whatsappStatus` y la vitrina la lee de ahí; "Mi panel", la barra
  de logos y la vitrina ("Administrar tienda") llevan al panel, y
  `/panel/organizacion/:id/inventario` y el `?edit=1` de una tienda redirigen a él.
  `ProductsPanel.jsx` se fue. El backend no cambió.

  Verificado en el navegador sin backend ni cuenta: la tienda y sus 3 productos son
  los de Deportes Cancún en la API pública de producción, leídos en solo lectura, y
  el resto del inventario (agotado, sin foto, oculto, inactivo, sin precio ni
  existencias) se armó en la memoria de la ventana, que contestó también lo que la
  página escribe. 31 comprobaciones de los botones de Productos (lo que manda cada
  uno, el filo amarillo y el número de la barra que se van y vuelven, la validación,
  la vista previa, filtros, búsqueda sin acentos, el menú con teclado y un 500 del
  servidor), 19 de cómo se llega y se sale (Mi panel, la vitrina, los enlaces viejos,
  una tienda ajena, el formulario de un medio guardando sus 12 campos), el perfil
  guardando con el país y el nombre nuevo en la barra, y nueve casos (vacío, perfil a
  medias, plan Pro, 58 productos con páginas, cargando, y las dos fallas). Las cuatro
  secciones y la ventana de un producto en 12 anchos de 1440 a 320 px: nada fuera de
  la pantalla ni desplazamiento de lado (el detector, con control positivo). 674
  unitarias, 15 de ellas nuevas en `storePanel.test.mjs`. Sin probar con una cuenta
  real ni en un teléfono real, y no se generó ningún link de invitación.

  Al revisarlo salió PD-46 (P2): la ruta pública que arma la página de una tienda
  manda también su plan y hasta cuándo lo pagó. Hoy no le pasa a nadie, porque la
  única tienda publicada está en plan gratuito.

  Desplegado ese día (`edf0866`): CI verde y Vercel lo sirvió, con la hoja del panel
  idéntica a la de la compilación revisada (el mismo nombre con hash y los mismos
  5,176 bytes). En el sitio público, con Deportes Cancún leída de la API real y la
  sesión y el inventario simulados en la ventana, salen las cuatro secciones; guardar
  un producto actualiza la tabla, el marcador y la barra; en tamaño de celular nada se
  desliza de lado, y Mi panel, el enlace viejo de Inventario y la vitrina llevan al
  panel. Sin errores en la consola y sin una sola escritura a la API: la del producto
  la contestó la ventana. Sigue sin probarse con una cuenta real y en un teléfono.

- **Mi panel, con las piezas del Panel Admin (2026-11-08).** Lo pidió Alfredo: que
  se viera más profesional. Eran dos bloques sueltos en la tarjeta negra: una
  cuadrícula de logos de 72 px sin nombre, tres botones "Registrar…" con el mismo
  peso que todo lo demás, y "Mi cartelera" con el % de aciertos metido debajo del
  título y todos los partidos pasados, uno tras otro. Ahora es la banda en verde
  noche con "Hola" y tu nombre y un marcador (organizaciones, por jugar, aciertos,
  por calificar), y abajo, en el lienzo negro y centrado: una ficha por organización
  con su escudo, su nombre, qué es y con qué rol entras, con "+ Registrar" como menú;
  y la cartelera en Próximos y Pasados, seis por lista y "Ver más", con lo que trajo
  cada partido en un renglón al pie de su tarjeta. Quien no administra nada ve su
  cartelera arriba y la invitación a registrar al final. Detalle en el README, "Mi
  panel".

  Dos cosas que salieron al probarla:

  - **"Próximos" se ordenaba solo por fecha**, y un partido del jueves que nadie
    cerró —en una categoría sin estado automático se queda programado para siempre—
    salía arriba del que estaba en vivo. Con seis por lista habría escondido a los
    que de verdad siguen. Ahora va lo que está en vivo, lo que sigue, lo que no tiene
    fecha, y al final lo que ya debió terminar (`matchState`, la cuenta del panel de
    una liga).
  - **El menú "⋯" del Panel Admin y del panel de una liga se abría 15 px a la
    izquierda de su botón** en cualquier página con barra de desplazamiento: medía
    con `window.innerWidth`, que la cuenta. Ahora usa `clientWidth`; comprobado en
    /admin y en Mi panel.

  Verificado en el navegador sin backend ni cuenta: la sesión simulada en la
  ventana, la cartelera armada con los partidos públicos de ONEFA (con las fechas
  movidas solo en esa copia) y toda escritura abortada. Cinco casos —quien administra
  siete organizaciones, con un logo roto y un nombre larguísimo; un aficionado sin
  organizaciones; una cuenta nueva; cargando; con error—, el primero en seis anchos
  de 1920 a 320 px y los demás en escritorio y teléfono: nada fuera de la pantalla
  ni desplazamiento de lado, el contenido centrado a 1920, y el nombre largo cortado
  en dos renglones solo donde no cabe (el detector, con control positivo). Los
  controles: el menú con ratón y con teclado (foco, flechas, Escape, Enter) y su
  opción navega; "Ver más" 6 → 18 → 20; "Dejar de seguir" bien (la tarjeta sale y
  "Por jugar" baja), con el servidor fallando y sin señal, cada aviso en su tarjeta.
  659 unitarias, 14 de ellas nuevas en `dashboard.test.mjs`. Sin probar con una
  cuenta real ni en un teléfono real.

- **"Mis notificaciones" es una pantalla del aficionado (2026-11-08).** Lo pidió
  Alfredo: que se viera mejor, llamativa y no tan seria como un panel de trabajo,
  porque quien más la abre es un aficionado. Vivía en el panel negro del área con
  sesión, con renglones de etiquetas chicas. Ahora va en la noche de la cancha, como
  la página de un partido: un encabezado con las yardas pintadas y cuántos avisos
  nuevos hay, la lista agrupada por día ("Hoy", "Ayer", la fecha) y una tarjeta por
  aviso con el color de su tipo en la franja y en el ícono, y el botón en amarillo.
  Mientras carga enseña tarjetas en gris que brillan; vacía, un balón que se mece, qué
  hacer para que lleguen avisos y "Explorar ligas y equipos". En el teléfono el ícono
  sube al renglón de la etiqueta: como columna le quitaba ~50 px a cada renglón.

  Al medir el contraste salieron dos textos abajo de 4.5:1: la etiqueta roja ("En
  vivo", "Cargo vencido"), 3.98:1 contra la tarjeta, y el subtítulo del encabezado,
  4.2:1 donde el degradado es más verde. Van aclarados (5.4 y 5.7); la franja conserva
  el rojo.

  De paso, un bug que ya venía de antes: traer la lista y marcarla como vista
  compartían un solo manejo de error, así que si fallaba la marca (se iba la señal
  justo después de cargar) salía "No se pudieron cargar tus notificaciones" encima de
  la lista ya cargada. Ahora la marca va aparte y, si falla, no se avisa: el balón no
  se pone en cero y lo nuevo vuelve a salir como nuevo en la próxima visita.

  Verificado en el navegador con la pantalla real, la sesión simulada y una bandeja
  inventada con los cuatro tonos, los tres orígenes, un tipo desconocido y varios
  días: nada se sale de la pantalla en 1280 y 360; carga, vacío y error; los colores
  que calcula el navegador son los medidos. El bug, con control: el mismo script de
  cinco casos (todo bien; falla la marca, con 500 o sin señal; falla la lista, con 500
  o sin señal), entrando por la campana desde otra página, reprodujo el letrero falso
  en los dos casos de la marca antes del arreglo y pasa los cinco después, con el
  evento que pone el balón en cero saliendo solo cuando la marca se guardó. Sin probar
  contra el backend real ni en un teléfono. El porqué, en "Notificaciones: la bandeja
  y el push" del README.

  Desplegado ese día (`25b2abe`): CI verde y Vercel lo sirvió; la hoja principal tiene
  el mismo hash que la compilación revisada (`index-4VjZtSVP.css`). En el sitio
  público, con la sesión simulada y entrando por la campana, sale la pantalla nueva en
  tamaño de celular y pasan los mismos cinco casos de la marca, sin nada fuera de la
  pantalla; lo único que la página quiso escribir fueron sus visitas a `/api/track`,
  abortadas. Sigue sin probarse con una cuenta real en producción.

- **El panel de una liga es una herramienta con secciones (2026-11-07).** Lo pidió
  Alfredo: que el panel de trabajo de una liga, en "Mi panel", se viera más
  profesional. Era una sola página dentro de la tarjeta negra, con "Liga" de título y
  un acordeón verde que, abierto, daba 210 renglones en ONEFA con cuatro a siete
  botones cada uno. Ahora se arma con las piezas del Panel Admin: barra lateral con la
  liga y siete secciones (Resumen, Torneos, Equipos, Sedes, Cobranza, Staff, Perfil),
  marcador arriba y trabajo abajo. Una rama se abre en su propia vista, con el
  calendario por jornada en forma de tabla de resultados, sus equipos por conferencia
  y sus conferencias. El Resumen dice lo que le toca a la liga —partidos por capturar,
  borradores, equipos sin conferencia, con la misma cuenta del aviso de la bandeja— y
  lo próximo y lo último, con "Editar" a un clic. Cobranza conserva su ruta y su
  contenido; ahora la envuelve el panel. Las ventanas son las mismas, movidas tal cual
  a `components/league/LeagueModals.jsx`. `LeagueStructurePanel.jsx` pasó de 1,193
  líneas a 121, y `styles.css` bajó 115.

  Dos arreglos que salieron al probarlo y valen también para el Panel Admin, que usa
  las mismas piezas: el menú "⋯" no pasaba el foco a sus opciones (nace escondido
  mientras se mide), así que con el teclado ni Escape ni las flechas funcionaban; y en
  el teléfono, una sección más corta que la pantalla estiraba la barra de arriba.

  Verificado en el navegador con el árbol real de `desarrollo-local`, leído en solo
  lectura con las rutas del backend tal cual, y la sesión simulada: ONEFA, LFA, una
  liga sin categorías y una vacía; los cuatro roles; las 10 secciones en 11 anchos de
  320 a 1440 sin nada fuera de la pantalla; las 18 ventanas sin restos de verde (con
  control: una sonda verde sí se detecta); 25 comprobaciones de controles, entre ellas
  que borrar un partido, agregar una conferencia, ocultar la liga e inscribir un equipo
  mandan la misma petición que antes; carga lenta y error. Sin probar contra el
  backend real ni en un teléfono. El porqué, en "El panel de una liga" del README.

  Desplegado ese día (`24ad096`): CI verde y Vercel lo sirvió; la hoja principal y las
  dos del panel tienen el mismo hash que la compilación revisada. En el sitio público,
  con una liga inventada y la sesión simulada, salen las siete secciones y una rama,
  en escritorio y en tamaño de celular, sin errores y sin una sola petición a la API;
  sin sesión, el panel pide iniciar sesión como antes. Sigue sin probarse con una
  cuenta real en producción: la primera vez que Alfredo lo use para capturar es esa
  prueba.

- **La fila del ranking dice cuántos aciertos cayeron en fase final (2026-11-07).**
  Lo pidió Alfredo: el primer lugar de ONEFA iba con 101 pts y 99/129 aciertos, y
  esperaba 101/129. No era un error: 97 aciertos de temporada regular más 2 de
  playoff, que valen 2 cada uno, comprobado partido por partido en las 38 filas.
  Eligió dejar la fracción en aciertos y decirlo en la fila:
  `99/129 aciertos · 2 en fase final · 77%`.

  `GET /predictions/ranking` y `GET /pools/:code/ranking` mandan ahora
  `correctFinalPhase`, contado con la misma pregunta que reparte los 2 puntos, y la
  frase vive en `utils/rankingFormat.js` para la pestaña Ranking, la quiniela y la
  imagen. De paso, la quiniela ya dice "1 predicción" en singular, y en celular el
  detalle baja a su propio renglón: a 360 de ancho salía en seis líneas y ahora en
  una, en las 38 filas.

  Verificado: `predicciones.e2e.mjs` 48/48 antes y 56/56 después; el SQL de antes
  contra el nuevo, en solo lectura sobre `desarrollo-local`, idéntico en las 36 filas
  del calendario y en las 8 quinielas, con los datos como están y con seis partidos
  jugados vestidos de PLAYOFF: esos pasan los puntos de 564 a 619, justo los 55
  aciertos que cuenta el dato nuevo. La pantalla, en diez anchos con el ranking real
  de ONEFA y el dato agregado a mano, porque producción aún no lo manda; las dos
  imágenes, sin ningún texto recortado; la quiniela, con una sesión simulada. El
  porqué está en "La fila dice aciertos" del README.

- **El home es un muro de cascos (2026-11-07).** Lo pidió Alfredo: que se viera más profesional
  y que los equipos no se acomodaran como dentro de una liga, porque eso le quita individualidad
  a cada uno. Cada equipo tiene ahora su nicho, con su casco en grande, encendido con su color, y
  su nombre en una placa, por abecedario y sin separarlos por liga. Las ligas llevan la misma
  anatomía, de lado; el lema subió a la primera pantalla, ya en chico y dentro del panel; medios y
  tiendas van en dos columnas; la carga en frío enseña el home apagado en vez de cuatro letreros, y
  la ficha de un equipo y sus dos vistas previas del editor llevan su color.
  `GET /leagues/all-teams` manda ahora `brand_color`, para que el color elegido por un equipo
  mande también aquí. El porqué está en la sección "El home" del README.

  Verificado con los datos públicos de producción, solo en lectura y con los POST bloqueados, y
  **solo en Chrome**: 26 anchos de 320 a 2560 px sin nada que se salga ni nombres recortados, y el
  lugar libre cerrando la última fila en todos; los estados de carga, vacío y error; nombres de 49
  letras, sin logo, con logo roto, con color elegido, 56 equipos (fila exacta), cinco ligas y
  patrocinadores encendidos; teclado, Enter y Esc, y cada enlace. La consulta nueva, en sesión de
  solo lectura contra `desarrollo-local`: las mismas 57 filas, con el resto de las columnas igual.
  El peso bajó de 6.1 MB a 1.2 MB en imágenes.

  Dos cosas salieron solo de correrlo. La región de una liga sobre su color reprobaba el contraste
  en 171 de 912 colores, aunque las cuatro ligas de hoy se veían bien: por eso va en su placa. Y el
  perfil de un equipo tronaba con `pintura is not defined` por un hook puesto en la función de al
  lado; esa pantalla pide sesión y ni las pruebas ni la compilación lo ven. Lo atrapó montarla de
  verdad en el navegador, sin sesión, con `import()` del módulo y el React de Vite.

  Desplegado ese día (`bc422b6`): CI verde, Vercel lo sirvió y Render ya manda `brand_color`. En el
  sitio público salen los 58 equipos encendidos y en abecedario, sin errores ni nada que se salga, en
  escritorio y en tamaño de celular. GRIZZLIES, el único con color elegido, ya sale con él en su nicho
  y en su ficha, y la página de ONEFA abre la ficha de un equipo con su color.

- **El Panel Admin se volvió una herramienta (2026-11-06).** Lo pidió Alfredo: que se viera
  como un panel profesional y que cada sección se reacomodara. Ocupa todo el ancho, con una
  barra lateral en verde noche, y cada sección tiene la misma forma: el marcador arriba y el
  trabajo abajo. En Ligas, Organizaciones y Usuarios las celdas del marcador son los filtros
  de una tabla con búsqueda y páginas, y cada fila lleva "Ver" y un menú `⋯` en vez de cuatro
  o cinco botones. El alcance de cada patrocinador pasó de Estadísticas a su propio lugar, y
  "Estadísticas" se llama ahora Resumen y abre con lo que te toca atender. El porqué está en
  la sección "Panel Admin" del README.

  Con los datos de `desarrollo-local` salieron cuatro cosas que nadie había visto. La gráfica
  de visitas pintaba pegados los días con visitas, y un mes con cinco días sueltos parecía
  cinco días seguidos. `COUNT(*)` llega como texto, así que `u.league_count !== 1` era
  verdadero siempre y decía "1 ligas". La línea de crecimiento casi no se veía, verde sobre
  una tarjeta verde. Y borrar con un error del servidor dejaba la ventana abierta sin decir
  nada.

  Verificación: 24 pruebas unitarias nuevas (`adminPanel.test.mjs`). `routes/admin.js` corrió
  tal cual contra `desarrollo-local` en una sesión de solo lectura, para sacar respuestas
  reales de la API, y con ellas se revisaron las seis secciones en Chrome: 15 anchos por 6
  secciones sin desbordes, y 57 comprobaciones de cada acción contra una API simulada en el
  navegador, dentro de la compilación de producción. Ese detector encontró un desborde que a
  ojo no se veía: el texto oculto del punto del Cron se salía de la barra deslizable y dejaba
  la página en 731 px de ancho en cualquier teléfono. Lo que **no** se probó es la escritura
  contra el backend real: las rutas no cambiaron, y las URL y los métodos salen del mismo
  `api/client.js`.

- **La página de una liga (2026-11-06).** Lo pidió Alfredo: que se viera más profesional y
  que los botones de contacto estuvieran a la vista. En una computadora la primera pantalla
  de ONEFA era solo la foto: el nombre quedaba abajo del doblez, los equipos a 1,500 px, los
  calendarios detrás de una pestaña cerrada y los contactos en una ventana que se abría
  tocando el logo, sin que nada lo dijera. Ahora el encabezado es una tarjeta del calendario
  a escala de portada, con el logo, el nombre, los contactos y la portada entera; abajo, los
  calendarios a la vista y los equipos en la franja del filtro "Equipo". La ventana del logo
  se fue, y con ella `.league-info-*`, porque todo lo suyo ya está en la página. El porqué
  está en la sección "La página de una liga" del README.

  Dos cosas salieron de medir y no de ver. Con portadas falsas de 2.6:1 y verticales, y con
  un nombre larguísimo, la primera versión recortaba hasta 62 % de la portada: de ahí el
  `contain` en todos los casos y `encabezadoApilado`. Y el contraste contra 906 colores
  con `pinturaDeZona` encontró que el 48 % de color inicial dejaba el texto gris reprobado
  en 4 de cada 10 logos: de ahí el 34 %, y que la nota vaya en cal.

  De paso, `linkDeWhatsApp`: el "55 5541 1027" que ONEFA capturó, como lo pide el
  formulario, armaba `wa.me/5555411027`, un número de Brasil. Diez dígitos son un número de
  México y llevan su 52. `FiltroEquipo` salió de `CalendarViewer.jsx` a `TeamStrip.jsx`.

  Verificada en el navegador con los datos públicos de las 4 ligas, leídos en solo lectura,
  y con 7 casos alterados solo en memoria (portada 2.6:1 y vertical, imagen rota, verificada,
  7 redes, nombre larguísimo, liga vacía), en 9 anchos de 1280 a 320: 99 mediciones sin nada
  fuera del panel ni scroll de lado. Los contactos, las fichas de equipo y de sede, Compartir,
  el teclado, entrar y regresar de un calendario y pasar de una liga a otra, por la página
  real. El filtro "Equipo" sale idéntico al sitio público en sus 34 tarjetas, con el control
  negativo en verde, y el panel del torneo no se movió. Las 4 ligas, también en la compilación
  real, sin errores en consola. 21 pruebas nuevas en `leagueDisplay.test.mjs`.

  Desplegada ese día (`0d3c45a`): CI verde, Vercel la sirvió a los 11 s, y en el sitio público
  las 4 ligas salen sin errores en escritorio y en tamaño de celular, con el WhatsApp de ONEFA
  ya en `wa.me/525555411027`.

- **El calendario: cada partido es una cancha (2026-11-06).** Lo pidió Alfredo: que las
  tarjetas parecieran los campos horizontales de la página de un partido, y que la vista
  se viera más profesional. Cada tarjeta es ahora la portada en chico, con los mismos
  `.mh-*` (`MatchField.jsx`) y la proporción real de un campo. Debajo, una placa con el
  alcance, la sede y el "¿Quién gana?", que salió del link porque un botón dentro de un `<a>`
  no es HTML válido. Alrededor: una sola barra de pestañas (eran dos, y las dos decían
  "Calendario"), el verde noche en vez del negro, el amarillo solo para lo seleccionado y lo
  que sigue, las jornadas como una franja de cancha, cada equipo con su end zone y sin
  emojis. La LFA ya dice dónde se juega, con el texto libre de `sedeDelPartido`. El porqué
  está en la sección "El calendario" del README.

  `GET /leagues/tournaments/:id/public`, `GET /leagues/categories/:id/matches` y
  `GET /board` mandan `home_brand_color` y `away_brand_color`, para que el color de la tarjeta
  sea el de la portada.

  **Regresar de un partido lleva a su tarjeta, y hay un botón a lo que sigue.** También lo
  pidió Alfredo: regresar llevaba hasta arriba, y con 145 partidos eso era perder el lugar. Ahora
  el botón de atrás cae en la tarjeta del partido que se abrió, y "Ver calendario completo" y la
  ruta de arriba de la portada, en la del partido que se está viendo. El dato vive en el
  historial, así que un calendario abierto de nuevo se queda arriba. "Ir a lo próximo" lleva a lo
  que sigue en la lista a la vista, y a lo que se está jugando si hay algo en vivo. De paso, un
  programado con fecha pasada ya no se lleva el aviso de "Próximo".

  **Lo que encontró medirlo.** La primera versión pintaba "Calendario completo" en 553 ms
  contra 140–168 de la anterior, y una primera medición decía 1 ms porque leía el DOM antes
  de que React lo cambiara: `.click()` se aplica en una microtarea. Con `content-visibility`
  y un solo `Intl.DateTimeFormat` por zona quedó en 91 ms. Eso abrió una regresión que solo
  salió probándola: "Ver bracket" se quedaba 911 px antes del bracket en un teléfono, porque el
  deslizamiento movía su propio destino. Ahora brinca y sostiene el destino 400 ms.

  Verificado en el navegador con los datos públicos de producción (ONEFA, LFA y la ruta vieja
  por categoría), en 1280, 820, 768, 375 y 320 px y en la compilación real: en vivo con y sin
  marcador, 100-99, sin marcador, fecha por definir, sin logos, nombres de 58 caracteres, scrimmage,
  sin jornada, con `brand_color` y ya votado; el flujo de votar con y sin sesión sin que navegue;
  Posiciones, Ranking y Quiniela; Mi Cartelera, y varias ramas con su "← Volver", simulados. Un
  detector sobre el DOM no encontró texto encimado, nada fuera de la tarjeta ni desborde de la
  página; solo 2 px sobre los números de yarda, que son decoración. Las tres consultas,
  en una sesión de solo lectura contra `desarrollo-local`: 466 filas idénticas a las de antes
  salvo las dos columnas, y con un color simulado llega en los 7 partidos del equipo. El regreso,
  en la compilación real y en los dos tamaños: atrás a media temporada y casi al final, ida y
  vuelta por el historial, con filtro, tras pasar a otros partidos con las flechas, desde "Ver
  calendario completo", desde la ruta de arriba y en la ruta vieja, con la tarjeta centrada (a
  lo más 1 px, y 7 px con el botón en teléfono) y el foco en ella. Abierto de nuevo y por la
  página de la liga se queda en 0. El botón no sale con la temporada terminada, al arrancarla ni
  sin lista, y "Ver bracket" sigue exacto.

  Desplegado ese día (`0c503ad`): CI verde, Vercel de inmediato y Render a los 51 s. En el sitio
  público, con su API real, en escritorio y en tamaño de celular: las 145 tarjetas de ONEFA
  pintadas, atrás y "Ver calendario completo" llegan a su tarjeta, "Ir a lo próximo" llega al
  partido marcado "Próximo", y Posiciones, la portada de un partido, las tres temporadas de la
  LFA, PFL y la ruta por categoría abren sin un error de JavaScript y sin desborde lateral.
  `getMatchParts` y `fechaLarga` contra el código anterior: 28,640 casos sin diferencia. Sin
  probar en un teléfono real ni en Safari.

- **Un equipo de liga llega a la pestaña Organizaciones cuando se entrega (2026-11-06).**
  Lo pidió Alfredo: al entregar un equipo creado por una liga no había dónde verificarlo,
  porque `GET /admin/organizations` descartaba todo equipo con `teams.league_id`, una
  columna que se queda puesta para siempre. Ahora la pregunta es si ya se administra solo,
  con la misma respuesta que usa el resto de la entrega (`orgTieneMiembrosSql`, junto a
  `orgTieneMiembros()`). Uno sin entregar sigue fuera: lo administra su liga.

  Su fila dice "Equipo entregado" y el nombre de su liga, sin "En el home" ni "Fuera del
  home", que no le aplican. Y al medirlo salió otro detalle: `PUT /manage/teams/:id` edita
  el nombre y el logo en `teams` sin copiarlos a `organizations`, y la pestaña leía de ahí.
  Ahora los lee de `teams`, sin reescribir filas; también para los independientes.

  **El botón "Ver" de un equipo enseña su ficha real (PD-43, nació y se cerró ese día).**
  Abría `/panel/organizacion/:id`, que arma la ficha con lo que quedó en `organizations`:
  el nombre y el logo de cuando nació, y "Todavía no agregó su información" con el perfil
  lleno, justo al ir a verificarlo. Ahora abre `TeamInfoPanel` encima de la lista, con los
  datos que trae `GET /admin/organizations`. No se arregló en `GET /organizations/:id`
  porque es público y no mira si la liga del equipo lo es: publicaría el contacto de
  equipos de ligas privadas.

  Verificado contra `desarrollo-local`: `invites-roles.e2e.mjs` (238 comprobaciones, 25
  nuevas en la sección 19, con la frontera de la ruta pública), con el SQL de antes y el
  nuevo comparados en solo lectura (entran exactamente los 68 equipos entregados, no sale
  nadie, ninguno de los 136 sin entregar aparece y ninguna fila que ya estaba cambió), y en
  el navegador, escritorio y 390 px: marcar y quitar la verificación desde la fila, y "Ver"
  en un equipo entregado y en GRIZZLIES, que abre con su portada, contacto, redes e
  insignia y se cierra con Escape y con la X. Queda abierto un pendiente de esa pestaña que
  ya existía: PD-42. Ver README, "Un equipo de liga entra a la lista cuando se entrega".

- **La imagen del bracket, un bracket clásico sobre la cancha de pie (2026-11-05).** Lo
  pidió Alfredo: más formal y profesional. Era la última imagen de competencia con la
  pieza vieja, y al verla con el bracket real de la Nacional resultó que además perdía
  datos: cortaba la hora de un partido en la publicación y la de los cuatro en la
  historia, a un día de que empezaran los cuartos.

  **Hubo dos versiones el mismo día.** La primera pintaba el bracket con cal, con un
  equipo hacia cada lado de dos líneas y la siembra, el récord y el marcador alrededor de
  un casco grande. Alfredo aprobó el fondo y regresó lo demás: *"no se distinguen las
  cosas porque quedan muchos numeros amontonados, por ejemplo no es claro el asunto de
  los marcadores"*. La que quedó es la forma de siempre: cada partido es una caja de dos
  renglones, con siembra, casco, nombre y marcador, y los dos marcadores uno encima del
  otro. La siembra es chica y gris, el marcador es lo más grande, y el récord se fue.
  Sigue en espejo, en tres columnas de 318 px: los cruces de una mitad no comparten
  altura, así que cada ronda va en el recodo del corchete que une a la anterior y la
  última sale derecho a la final, sobre la yarda 50. Nombres de 17 a 24 px en la Nacional.

  **La decisión de fondo:** las líneas van sólidas, como en cualquier bracket, aunque
  este se reacomoda y el corchete no es un camino fijo. La primera versión las punteaba;
  Alfredo pidió clásico, y lo que lo sigue diciendo es "Se reacomodan cada ronda", en el pie.

  **Lo que se movió:** la cancha de pie —marco, end zones, líneas de yarda y cabecera—
  salió de `standingsShareCard.js` a `shareCardField.js`, para que las dos imágenes
  compartan una sola. `playedDay()`, nueva y con su prueba, da el día de un cruce jugado,
  que la imagen escribe en vez de repetir "FINAL". `geometria()`, `columnas()` y
  `centroDe()` se exportan para probarlas.

  **Verificada** con el bracket público de la Nacional y, para lo que todavía no pasa,
  con el `buildBracket()` real del backend: todas las etapas hasta el campeón, 14 Grandes
  con sus datos reales, de 2 a 16 equipos, descansos, sin logos, siembras empatadas y
  nombres larguísimos. Un detector sobre `fillText` no encontró en las 28 imágenes nada
  recortado, encimado o fuera de la cancha, y por la página real funcionó en escritorio y
  en tamaño de celular, sin errores. La imagen de la tabla no se movió: 10 imágenes iguales
  píxel por píxel contra el código anterior, con el control viejo contra viejo en cero y
  un control negativo que sí encuentra diferencias. Lo que encontró verla en todas sus
  etapas está en el README. Desplegada ese día (`5dbbdfe`), con el CI verde: en el sitio
  público salió el bracket de la Nacional en sus dos formatos, en escritorio y en tamaño
  de celular, con los datos de producción y sin errores, y la imagen de la tabla sigue
  igual. Sin probar en un teléfono real ni en Safari.

- **La imagen de la tabla, una cancha de pie (2026-11-05).** Lo pidió Alfredo al ver la
  versión de ese mismo día: la cancha de arriba no hacía falta, le quitaba protagonismo
  a las cifras, y le quitaba neutralidad al medio al pintar la imagen con el primer
  lugar; si iba a parecer una cancha, tenía que ser una cancha vertical, con las end
  zones arriba y abajo y los renglones de los equipos como sus líneas. Eso es ahora:
  cada equipo es una franja de pasto, lo que los separa es una línea de yarda, y las
  dos end zones son de un color fijo y llevan el título y el pie. La columna pintada
  del color de cada equipo también se fue, porque a la izquierda de esta cancha hay una
  banda, no una end zone: el color lo pone el casco.

  **Lo que se movió:** sin portada, `tableLeader()` se fue con su prueba y
  `sombraDeEndZone` dejó de exportarse. `geometria()` se exporta para probarla: que
  renglones y end zones sumen exactamente el alto, que la cancha sea lo principal con
  cualquier número de equipos y los topes del renglón y del casco. Las cifras ya pueden
  llegar a 44 px, y al crecer enseñaron un error de la regla anterior: un nombre que no
  cabía ni a la mínima dejaba de contar, las cifras no cedían y salía "P…". La regla
  ahora mira cuántos nombres se recortan y que no se vean chicos junto a sus cifras.

  **Verificada** con las 9 tablas públicas de producción, leídas en solo lectura, en
  los dos formatos: un detector sobre `fillText` comprobó en las 18 imágenes que ningún
  nombre se recorta, ningún texto se encima y nada se sale de la cancha. Con los datos
  alterados solo en memoria, 20 imágenes de los casos que no traen, y por la página real
  en escritorio y celular. Cifras de la Nacional: de 25 a 28 px. Desplegada ese día
  (`0fc5578`), con el CI verde: en el sitio público salieron las dos imágenes de la
  Nacional en escritorio y las de la LFA en tamaño de celular, con los datos de
  producción y sin errores; las de un partido, en sus tres formatos, y la del bracket
  también. Sin probar en un teléfono real ni en Safari.

- **La imagen de un partido, también en horizontal (2026-11-05).** Lo pidió Alfredo:
  una tercera opción junto a Publicación e Historia, la más fiel a la forma de la
  cancha y a la portada de la página, con la misma información que la publicación.
  Mide 2160×960, la proporción real de un campo, con el acomodo de la computadora: un
  casco de cada lado y la hora o el marcador en medio, y la liga centrada arriba. La
  primera versión llevaba el logo de CFBAMX en la esquina y no llevaba récord: Alfredo
  quitó lo primero y regresó lo segundo.

  **Lo que se movió:** el formato vive en `matchShareCard.js` y no en `FORMATS`, porque
  las demás imágenes pintan un botón por cada formato de esa lista y no saben dibujarla.
  `bloqueDuelo` recibe sus medidas, y el marcador y "Marcador por capturar" se ajustan
  al ancho que les toca, lo que en las verticales no cambia nada: comparadas con el
  código anterior en 12 imágenes de 6 partidos, salen iguales byte por byte.

- **La imagen de la tabla de posiciones, sobre la misma cancha que la de un partido
  (2026-11-05).** Lo pidió Alfredo: que se viera más profesional, con un estilo
  parecido a la imagen de los partidos. Era un panel oscuro sobre la cancha clara, y
  ahora es la cancha de noche: la end zone de la izquierda baja por toda la tabla,
  partida en el color de cada equipo con su lugar y su casco, y las end zones de
  arriba llevan al líder. Dice lo mismo que antes, con todas las columnas y marcas,
  y se lee mejor: en la tabla de 19 equipos los renglones pasaron de 41 a 50 px y las
  cifras de 17 a 25.

  **Lo que se movió:** la cancha, las end zones, los cascos y la letra salieron de
  `matchShareCard.js` a `utils/shareCardField.js`, para que las dos imágenes sean la
  misma pieza. Las columnas ya no llevan un ancho fijo en `IMAGE_COLUMNS`: se miden
  contra los datos. `useTeamPaint.js` estrena `pinturaDelLogo`, la misma lectura sin
  React. `GET /leagues/branches/:id/standings` trae `brand_color` en cada renglón,
  y la página le pasa a la imagen la liga y el año.

  **Verificación:** ver `docs/ESTADO.md`. Las decisiones están en el README, "La
  imagen para compartir" de "Tabla de posiciones". La de un partido no cambió: su
  código viejo y el nuevo, con los mismos datos, dieron los mismos pixeles en 17 de 18
  casos, y en el otro unas decenas de bytes dentro de un casco, la zona en que el
  código viejo difiere contra sí mismo cuando Chrome decodifica un logo recién bajado. Desplegada ese día
  (`9bea038`) y comprobada en el sitio público.

- **"Generar imagen" de un partido, igual a su portada (2026-11-04).** Lo pidió
  Alfredo: la página ya era la cancha de noche con los cascos frente a frente, y
  la imagen seguía siendo la de antes, con la cancha clara y los logos en círculo.
  Ahora es la misma portada, con las end zones pintadas del color de cada equipo,
  en publicación y en historia; la historia lleva además "Cara a cara".

  **Lo que se movió:** lo que dice la portada salió de `MatchHero.jsx` y
  `MatchPage.jsx` a funciones puras de `utils/matchDisplay.js`, para que la página
  y la imagen no puedan decir cosas distintas. La imagen del partido también
  estrena la sede de texto libre de la LFA. `loadImageWithin` y `wrapLines`, que
  repetían la tabla y el bracket, pasaron a `shareCardCommon.js`.

  **Verificación:** ver `docs/ESTADO.md`. Las decisiones están en el README, "La
  imagen para compartir". Desplegada ese día (`f340844`) y comprobada en el sitio
  público.

- **La página de un partido, rehecha (2026-11-04).** Lo pidió Alfredo: era una
  tarjeta con botones amarillos sobre tres fichas sueltas, "dispersa y recopilada
  sin orden", y la quería al nivel de un evento deportivo importante. Ahora la
  portada es la cancha de noche, con cada end zone pintada del color de su equipo
  y los dos cascos frente a frente, y debajo una sola placa ordenada por tres
  preguntas: quién llega mejor, cómo lo veo y cómo llego. Todo lo que no estaba en
  pantalla ya estaba en la base.

  **Lo nuevo:** `GET /leagues/matches/:id/context`, con el récord y el lugar A LA
  FECHA del partido, los últimos resultados, los enfrentamientos anteriores y el
  resto de la jornada. El color de cada equipo se lee de su logo en el navegador
  (`utils/teamPaint.js`), porque solo 1 de 217 equipos capturó `brand_color`. El
  partido agrega `phase_name`, `phase_type`, `tournament_year`, `branch_name` y
  `brand_color`.

  **Se arregló de paso:** la LFA no decía dónde se jugaban sus partidos (no tiene
  sedes registradas y la página ignoraba `matches.venue`); Hotel, Vuelo y Boletos
  se seguían ofreciendo en un partido terminado; el botón de Maps ponía la
  dirección como link aunque fuera texto; un partido en vivo no enseñaba su
  marcador aunque ya lo hubieran capturado.

  **Lo que se movió:** el ciclo que arma las tablas salió de `loadCompetition()` a
  `tablesOf()`, sin cambiar el cálculo. Las tablas y brackets de las 41 ramas de
  `desarrollo-local` salieron idénticos byte por byte antes y después, y con los
  datos públicos de producción reproduce las 59 filas publicadas de ONEFA y LFA.
  La ventana del buscador de vuelos y la de "Generar imagen" sustituyen a sus
  paneles dentro de la tarjeta, que ya no existe. Se borraron las fichas embebidas
  (`inline` de `TeamInfoPanel` y `VenueInfoPanel`) y los estilos de la tarjeta.

  **Verificación:** ver `docs/ESTADO.md`. Las reglas de color, de "a la fecha" y de
  "Cara a cara" están en `matchContext.test.mjs` y `matchPage.test.mjs`. Desplegada
  ese día (`9bb4555`) y comprobada contra la API y el sitio públicos.

- **Del lado derecho del bracket, el logo de visitante (2026-11-01).** Lo pidió
  Alfredo al ver el bracket de la Nacional publicado: casi todos los escudos
  son cascos que miran a la derecha, y del lado derecho del espejo le daban la
  espalda al centro. Ahí cada equipo lleva ahora su logo de visitante —el que
  sube mirando al otro lado— y, si no tiene, el de siempre, como ya pasaba en
  la página de un partido. Vale para la página y para "Generar imagen", que
  deciden con la misma función (`logoForSide`, en `utils/bracketFormat.js`).
  El campeón, al centro, y la lista del teléfono no tienen lado: siguen con
  el de siempre. El backend agrega `away_logo_url` a cada sembrado y
  participante, con el mismo `NULLIF(…, '')` de la entrada del 2026-10-04: la
  cadena vacía que deja "Quitar" cuenta como sin logo.

  **Verificado:** la consulta de equipos de `HEAD` contra la nueva, en sesión
  de solo lectura sobre `desarrollo-local` (rama Varonil de ONEFA): las mismas
  33 filas, más la columna nueva. En el navegador, el bracket real de
  producción (API pública) con los logos de visitante de esa rama, en dos
  escenarios: el de hoy, con un equipo del lado derecho sin logo de visitante
  (sale con el de siempre), y uno con la final jugada y campeón del lado
  derecho; la página y la imagen descargada.

- **El bracket de los playoffs, al final del calendario (2026-11-01). Cierra
  PD-40.** Lo pidió Alfredo cuando la Conferencia Nacional de ONEFA terminó su
  temporada regular, con una imagen de guía y una condición: que no cree
  partidos. El bracket se arma al leer, como la tabla: la siembra sale de la
  regla de clasificación y las tablas (todos los primeros, luego los segundos,
  luego los lugares extra, cada lugar ordenado con los criterios de los
  mejores terceros), los cruces van 1–8, 2–7, 3–6 y 4–5, y cada partido se
  encuentra por la pareja de equipos. Sin columna nueva ni migración. Alfredo
  decidió tres cosas: las rondas siguientes **se reacomodan** (el mejor
  sembrado vivo recibe al peor; en 2025 la Nacional jugó semis 1–4 y 2–3), el
  bracket **sale solo al terminar la temporada regular** de su conferencia, y
  lleva **"Generar imagen"** con el estilo de CFBAMX. Va uno por conferencia,
  con un botón "Ver bracket" arriba del calendario; en la computadora en
  espejo, como la imagen de guía, y en el celular ronda por ronda. La vista
  previa de ⚙ competencia lo enseña antes de publicarse, con cuántos partidos
  faltan. El detalle, en el README, "El bracket de los playoffs".

  Verificado sin tocar la base de producción: con las tablas y los 141 partidos
  de ONEFA leídos de la API pública, la función del backend da la siembra que
  publicó la liga (Leones UANQ, Águilas UACH, Pumas Acatlán, Tecos UAG, Potros
  Salvajes UAEM, Potros ITSON, Lobos UADEC y Búhos IPN), publica Nacional (77
  jugados, 0 pendientes) y no 14 Grandes (faltaban 7). Las rutas, contra
  `desarrollo-local`. En el navegador, con ese bracket inyectado porque ahí
  ONEFA no tiene fases: escritorio y 390 px, cuartos jugados con una sorpresa,
  semifinales reacomodadas y campeón; la imagen en publicación e historia; la
  vista previa del panel; y LFA, que sin regla no lo pide. Verlo encontró tres
  cosas que ninguna prueba veía (la final en blanco con un finalista ya
  conocido, "FINAL · FINAL" bajo el campeón, "Partido por capturar" en la
  página pública), corregidas. 318 pruebas del backend y 187 del frontend, en
  verde.

  **Desplegado ese mismo día** (`293027c`), a pedido de Alfredo ("commit y
  push a main"). El CI pasó; Render respondió la ruta nueva a los 74 s del
  push, y su respuesta es idéntica al bracket que se había calculado antes de
  desplegar —misma siembra, mismos cruces—, con la Nacional publicada (77
  jugados, 0 pendientes) y 14 Grandes todavía no. En el sitio público, la página
  de ONEFA enseña el bracket de la Nacional al final del calendario, sin
  errores. LFA, sin regla de clasificación, llega con `has_playoffs` en falso
  y su página no lo pide.

  **De paso se cierra PD-14** ("ONEFA sin competencia configurada"): medido
  el mismo día en la API pública, la rama Varonil de ONEFA ya tiene el Modo
  ONEFA aplicado en producción —fases, la regla de cada conferencia y el
  título—, y su tabla se ve. PD-14 decía que eso llevaba la tabla de nivel 4 a
  5; no se movió, porque el nivel 5 pide datos de uso y no se midieron.

- **La ventana de un partido ya no se sale de lado (2026-11-01).** Lo pidió
  Alfredo: en "Nuevo partido" y "Editar partido", la fila de Equipo local y
  Equipo visitante no cabía y la ventana tenía barra de lado. La causa: las
  dos columnas eran `1fr 1fr`, y una columna así no se encoge por debajo de lo
  más ancho que trae; un `<select>` mide lo que su opción más larga, así que a
  480 px el selector de equipo, con su escudo, empujaba la ventana. Dos
  arreglos. La ventana del partido pasa a 640 px (`.modal:has(.match-form)`,
  el mismo patrón que ya ensanchaba el editor de equipo y el modelo de
  competencia). Y `.field-row` usa `minmax(0, 1fr)`, con `min-width: 0` en el
  selector, para que un nombre muy largo se recorte dentro de su selector en
  vez de desbordar. A 320 px la fila de Sede tenía el mismo problema
  ("+ Crear sede" se salía 18 px), y se arregló igual.

  Verificado en el navegador contra `desarrollo-local` a 1366, 390 y 320 px:
  sin barra de lado en ninguno, ni con un nombre de equipo de 70 letras metido
  a mano en los dos selectores. El editor de equipo, el otro formulario con
  `.field-row` que vive en una ventana, quedó igual: 560 px y columnas
  parejas.

- **Un partido se puede guardar con "Fecha por definir" (2026-11-01).** Lo
  pidió Alfredo: "Crear partido" no dejaba guardar sin fecha, y hay partidos
  —y calendarios enteros— que se publican antes de tenerla. Ahora hay una
  casilla "Fecha por definir" bajo "Fecha y hora"; marcada, esconde la fecha y
  la zona horaria. Sin fecha es `match_date` en `NULL`, sin bandera aparte ni
  fecha de relleno: la migración solo le quita el `NOT NULL`. Las decisiones
  —solo fecha, no "hora por definir"; se puede votar; va al final de su
  jornada; el Excel la acepta— están en el README, "Partidos con fecha por
  definir".

  Lo que no se veía y salió al recorrer cada lector de la fecha: `new Date(null)`
  es 1970, no "inválido". Con el estado automático encendido, un partido sin
  fecha salía **Finalizado**; en "Mi cartelera" quedaba hasta arriba; el widget
  de vuelos sugería el 31 de diciembre de 1969. En el ranking, `null <= ahora`
  es `true` en JS, así que un partido sin fecha detenía el cierre de toda su
  jornada; y en "te falta votar", su `NaN` apagaba el recordatorio de la
  jornada entera. En la tabla, `String(null)` es `"null"`, que como texto le
  gana a cualquier fecha: un partido finalizado sin fecha pasaba por el más
  reciente en la racha y en el partido decisivo del campeón.

  De paso, el importador de Excel ya no corre en silencio una fecha que no
  existe (31/02 se guardaba como 3 de marzo): la importa sin fecha y lo avisa.
  Las dos copias del código que leía la fecha de una fila quedaron en una sola
  función pura (`utils/fechaPorDefinir.js`), con sus pruebas. Y el voto ahora
  también se cierra en cuanto el partido está En vivo o Finalizado, que es lo
  que ya hacía la pantalla.

  Verificado contra `desarrollo-local`. En solo lectura, las flechas de
  anterior/siguiente dan lo mismo que antes en los 228 partidos, y en una
  simulación con ONEFA (dos partidos de la J5 y la J9 entera sin fecha)
  quedan en el mismo orden que el calendario. El cierre del voto no cambia en
  ningún partido real. La migración, en una transacción con `ROLLBACK`: 56 ms,
  ninguna fila movida. `predicciones.e2e.mjs` con una sección 7 nueva: 48 ok,
  0 fallas. Un Excel con seis filas, cinco sin fecha útil: 6 importados, 0
  omitidos, con aviso en las tres que traían algo inservible. Y en el
  navegador, en escritorio: crear el partido sin fecha desde la ventana,
  editarlo para ponerle fecha, la tarjeta del calendario, la página del
  partido y la imagen para compartir.

## Octubre 2026

### Cambios

- **En "Ver por: Jornada", los recuadros de jornadas se quedan arriba
  (2026-10-30).** Lo pidió Alfredo: al abrir una jornada desaparecían los
  recuadros y para ver la siguiente había que regresar o volver a picar
  "Jornada". Ahora siguen arriba, la jornada abierta se marca con borde
  amarillo y sus partidos salen debajo; cambiar de jornada es un clic. Ya no
  hace falta "← Todas las jornadas" y se quitó. Las demás vistas (Equipo,
  Sede, Grupo, Conferencia) siguen igual.

  De paso, una jornada con nombre en vez de número ya no se sale de su
  recuadro: "SCRIMMAGE" se pintaba a 28 px en el lugar del número y repetido
  abajo. Ahora el nombre va una sola vez, a 14 px, y "N partidos" queda a la
  altura del de los recuadros vecinos. Las de la base son SCRIMMAGE,
  SEMIFINAL y FINAL; un nombre que no quepa se parte en vez de salirse.

  Verificado en el navegador (escritorio a 1366 px y celular a 320 y 390 px)
  con la rama Varonil de Liga Mayor de `desarrollo-local` (12 jornadas): de la
  3 a la 4 con un clic, la URL pasa a `sel=4` y salen sus 14 partidos. En
  celular los 12 recuadros ocupan ~430 px antes de los partidos. Las jornadas
  con nombre, en esa rama y en la del torneo 17 (SEMIFINAL, FINAL): ningún
  elemento se sale de su recuadro, ni con la cuadrícula forzada al recuadro
  más angosto (90 px), donde "SCRIMMAGE" mide 63 px de los 68 que caben.

- **La página de una tienda deja la cancha: ahora es una vitrina
  (2026-10-30).** Lo pidió Alfredo: con la cancha de fondo, la página pública
  de una tienda se veía infantil. Ahora el logo y el nombre van en una placa
  verde casi negra, y el catálogo en blanco, con las fotos cuadradas y sin
  recortar y los precios alineados por fila. CFBAMX se queda en el verde de la
  placa, en el amarillo del sello y del botón de WhatsApp, y en su logo chico
  en el pie. "Editar" sigue sobre la cancha. De paso, los precios con centavos
  ya no salen "$850.5", la etiqueta "STORE" en inglés desapareció, y un
  catálogo vacío o que no cargó lo dice. El detalle está en el README, "La
  vitrina de una tienda".

  Verificado en el navegador (escritorio a 1366 px y celular a 390 px) con la
  fila real de "Deportes Cancún" y sus tres productos de `desarrollo-local`,
  contestados desde el propio navegador, sin backend ni escrituras. Se
  probaron seis escenas: la tienda tal cual, ya publicada; con todo lleno
  (portada, verificada, Pro con WhatsApp, contacto, redes, productos sin foto y
  sin precio); la mínima, sin logo ni productos; la del dueño, privada y
  publicada; y la del catálogo que no carga. La ida y vuelta a "Editar" y la
  salida al home regresan la cancha, el `theme-color` y el título. 452 pruebas
  unitarias. No se probó contra el backend real ni en Safari de iPhone.

- **Las visitas del admin ya no cuentan en "Visitas a Home" (2026-10-30).** Lo
  pidió Alfredo: sus propias visitas inflaban la estadística. Home manda la
  sesión con la visita; si es del admin, `POST /track` guarda ese `visitor_id`
  en la tabla nueva `internal_visitors`, y las tres cifras de Home en
  `GET /admin/stats` (total, únicos y los 30 días) lo descuentan al leer. No se
  borra ninguna fila de `page_views` (regla 4), así que también salen las
  visitas que ese navegador hizo antes de quedar marcado y las que haga ya sin
  sesión. Lo que no alcanza: las visitas viejas sin `visitor_id` (917 de 1407
  en `desarrollo-local`) y un navegador donde el admin nunca abre Home con su
  sesión. Las impresiones y clics de patrocinadores no cambian.

  Verificado en solo lectura contra `desarrollo-local`, con el SQL sacado del
  propio `admin.js` de HEAD y del árbol: sin nadie marcado da idéntico
  (1407 visitas, 102 únicos); al marcar al visitante más frecuente, el total
  baja exactamente sus 185 visitas y los únicos baja 1. `POST /track` con
  sesión de admin no se corrió de punta a punta.

- **Ciudad, institución y link de Google Maps en la ficha de un equipo
  (2026-10-30).** Lo pidió Alfredo: "Ubicación" se cambia por "Ciudad", y se
  agregan "Institución" y el link de Google Maps. Tres columnas nuevas en
  `teams` (`city`, `institution`, `maps_url`) y no `location` renombrada: al
  censarla en `desarrollo-local`, 37 de los 63 equipos que la llenaron tenían
  su universidad o un estado. Alfredo decidió que arranquen vacías; `location`
  se queda como respaldo y ya no se escribe ni se muestra. El link se valida
  con el mismo `isValidGoogleMapsUrl` de las sedes y no se pasa a mayúsculas.
  Detalle en el README, "La ficha de un equipo".

  Verificado contra el backend de pruebas: las tres lecturas públicas (la
  ficha dentro de un partido, el home y la pestaña Equipos de ONEFA) traen las
  columnas nuevas y ya no `location`. En el navegador, con el dueño de un
  equipo de la suite de roles: el formulario rechaza un link de Waze, ciudad e
  institución se escriben en mayúsculas, guardar deja el link con sus
  mayúsculas, y el perfil y la ficha pública del partido enseñan "UANL",
  "MONTERREY" y "Ver en Google Maps" (pestaña nueva, `noopener`). El `PUT`
  contesta 400 a `evil-google.com/maps` y uno que solo manda el nombre no borra
  lo demás. 283 unitarias del backend, 167 del frontend y el build.

- **YouTube en la ficha de un medio (2026-10-30).** Lo pidió Alfredo, después
  de la portada y las demás redes: para un medio es donde viven sus
  transmisiones. `organizations.youtube_url` —el nombre de `leagues`—, en una
  migración nueva al final de `db.js` porque la tanda anterior ya estaba en
  `main`; entra a `CAMPOS_DE_FICHA`, al `PUT /organizations/:id` con su
  validación, al formulario y a la ficha, entre Instagram y TikTok como en la
  de una liga.

  Verificado contra el backend de pruebas: el `PUT` guarda el enlace, contesta
  400 a uno sin `https://` y no lo borra cuando solo se manda el nombre; el
  directorio y "También transmiten" traen la columna; en el navegador, el
  formulario enseña el campo con lo guardado y la ficha el botón, que abre en
  una pestaña nueva. 283 unitarias del backend, 167 del frontend y el build.

- **La ficha sustituye a la vista pública de la página de un medio
  (2026-10-30).** Lo pidió Alfredo: con el home y "También transmiten" abriendo
  la ficha, a esa vista ya no llegaba nadie. Se borró para medio, clínica y
  marca; la tienda la conserva, porque ahí están su catálogo y el botón de
  WhatsApp, y el home todavía lleva a ella. Quien administra un medio cae
  directo en el formulario, y "Ver como público" le abre la ficha encima; quien
  llega por la URL sin administrarlo (el "Ver" del panel admin, un link viejo)
  ve la ficha, y al cerrarla va al home. Tabla en el README, "Organizaciones:
  publicar y verificar".
  - De paso: guardar dejaba a la página sin el nombre del país (el `PUT`
    regresa la fila sin el `JOIN` del `GET`), y la ficha lo perdía hasta
    recargar. Ahora se completa con la lista de países que ya tiene la página.

  Verificado en el navegador, contra el backend de pruebas: el medio de
  prueba abre directo en el formulario; "Ver como público" abre su ficha y
  Escape la cierra; elegir México y guardar lo deja en la ficha; ESPN Mx,
  abierto por URL con una cuenta que no lo administra, se ve como su ficha y
  cerrarla lleva al home; la tienda de prueba sigue con su página y su
  catálogo, y "Editar" / "Ver como público" van y vienen sin ficha. 167
  unitarias del frontend y el build.

- **Portada, redes y contacto en la ficha de un medio (2026-10-30).** Lo pidió
  Alfredo: un medio puede poner foto de portada, Facebook, Instagram, TikTok,
  correo y número de contacto, además de lo que ya tenía. Seis columnas nuevas
  en `organizations`, con los nombres de `teams` y `leagues`; valen también
  para tienda, clínica y marca porque comparten página y formulario. Detalle y
  porqués en el README, "Organizaciones: publicar y verificar → Lo que enseña
  su ficha".
  - `PUT /organizations/:id` las acepta y valida (direcciones y correo); la
    ficha del home, "También transmiten" y la página de la organización las
    enseñan. Las dos lecturas públicas que arman la ficha nombran sus columnas
    desde una sola lista, `CAMPOS_DE_FICHA`.
  - El formulario avisa que todo lo de "Contacto y redes" es público, y va en
    la tarjeta negra de los editores de equipo y de sede
    (`.team-editor-preview`, que pasa los campos de verde a gris): sobre la
    cancha, un formulario así de largo no se despegaba del fondo. Dentro del
    panel, correo y teléfono llevan `minWidth: 0`: el teléfono se salía por la
    derecha, con su contador cortado.
  - La portada de la página se recorta a banner 3:1: la primera prueba, con una
    imagen cuadrada, ocupaba la pantalla entera.

  Verificado así:
  - las dos consultas públicas contra las de HEAD, en solo lectura sobre
    `desarrollo-local` y con un CTE que agregaba las columnas antes de que
    existieran: los 2 medios del directorio y las 3 transmisiones visibles
    salen idénticos en las columnas de antes, con las nuevas en NULL; simulando
    un medio con todo lleno, salen sus seis valores y las demás siguen en NULL;
  - `invites-roles.e2e.mjs`: 213 ok, 0 fallas; 283 unitarias del backend (3
    nuevas, de `CAMPOS_DE_FICHA`), 167 del frontend y el build;
  - el `PUT` con `curl` sobre el medio de prueba de la suite: guarda los seis,
    400 con TikTok, correo o portada inválidos, mandar solo el nombre no borra
    lo demás, 403 a quien no lo administra y 404 al público mientras es
    privado;
  - en el navegador, escritorio y celular: el formulario frena un TikTok sin
    `https://`, guarda uno bueno y borra el teléfono (confirmado leyendo del
    servidor); la página enseña portada, correo y los cuatro botones; la ficha
    del home, con el directorio simulado —sin escribir en la base— para incluir
    al medio privado, enseña lo mismo, y la de ESPN Mx, que no llenó nada, se ve
    igual que antes;
  - el formulario en la tarjeta negra, midiendo en el navegador: en escritorio
    correo y teléfono miden lo mismo y terminan dentro del panel; en celular se
    apilan, ningún campo se sale y no hay desplazamiento horizontal; y guardar
    sigue funcionando.

- **Un medio se abre en una ficha, como un equipo (2026-10-30)**, en el home
  y en "También transmiten" de un partido. Lo pidió Alfredo: tocar un medio
  mandaba a su página (`/panel/organizacion/:id`); ahora abre su ficha encima
  de la pantalla (`OrganizationInfoPanel`), con el mismo diseño que la de un
  equipo: logo, nombre, "✓ Verificada", país, descripción y sitio web, que es
  todo lo que esa página le enseña al público.
  - En el home, los datos ya venían en `GET /organizations`. Las tiendas
    siguen llevando a su página, donde tienen su catálogo y el botón de
    WhatsApp.
  - En el partido, solo cuando el medio no puso link para ese partido; con
    link, el logo sigue abriendo su transmisión. `GET /broadcasts/match/:id`
    trae ahora país, descripción y sitio web: lo mismo que el directorio ya
    muestra de un medio publicado.
  - La ficha se monta en `document.body` y corta los toques: en el partido,
    deslizar el dedo cambia de partido, y los eventos de React suben por el
    árbol de componentes aunque haya portal.

  Verificado así:
  - la consulta nueva contra la de HEAD, en solo lectura sobre
    `desarrollo-local`: las mismas 3 transmisiones visibles de 5, en el mismo
    orden y sin diferencias en las columnas de antes;
  - `invites-roles.e2e.mjs`: 213 ok, 0 fallas (la sección 18 cubre "También
    transmiten"); 280 unitarias del backend, 167 del frontend y el build;
  - en el navegador, escritorio y celular: los dos medios del home, con y sin
    sitio web, y con la respuesta simulada —sin escribir en la base— uno con
    descripción, uno sin nada (iniciales y aviso, sin pastilla) y una tienda,
    que sigue siendo enlace. El partido 604 (ESPN Mx sin link) abre la ficha
    y el 603 (con link) sigue abriendo YouTube. Escape, la ✕ y el clic fuera
    la cierran, un clic dentro no; deslizar dentro de ella no cambia de
    partido, y el mismo gesto sobre la tarjeta del partido sí.

- **Publicar y verificar una organización son dos botones (2026-10-29)**,
  como en las ligas. Lo pidió Alfredo: en la pestaña Organizaciones del panel
  admin, "Marcar verificada" también publicaba — metía al medio o a la tienda
  al directorio del home y, a un medio, le daba permiso de transmitir. Ahora
  "Publicar / Ocultar" (`organizations.is_public`, columna nueva) dice si la
  plataforma la muestra, y "Marcar verificada" solo pone la insignia: la
  palomita en el directorio y "✓ Verificada" en su página. Lo demás lo decidió
  Alfredo:
  - una privada no existe para el público: su página y su catálogo dan 404,
    como una liga oculta, salvo a quien la administra y al admin;
  - un medio necesita las dos para transmitir, y se resuelve al leer:
    ocultarlo o quitarle la verificación lo saca de "También transmiten" sin
    borrar su fila;
  - los equipos independientes no se publican desde ahí: lo sigue decidiendo
    el equipo con "Mostrar en el home";
  - la solicitud de publicación con avisos quedó fuera. Pasó a "Siguiente
    alcance", porque un medio o una tienda no tienen bandeja.

  La columna se llena una vez con `is_verified`, así que al desplegar nadie se
  mueve. Verificado así:
  - con ROLLBACK sobre `desarrollo-local` y el SQL exacto de `db.js`: el
    directorio de medios y tiendas sale idéntico al de antes, ninguna otra
    columna se mueve, y un segundo arranque no vuelve a publicar la que se
    ocultó;
  - `invites-roles.e2e.mjs`, con una sección 18 nueva (28 comprobaciones,
    213 ok en total);
  - en el navegador, en escritorio y a 390 px: la pestaña del admin, el
    directorio del home, la página como público, como admin y como su dueño,
    y el "Panel de medio" de un partido, que aparece y desaparece.

  Diez pruebas nuevas (`orgVisibility.test.mjs`). Ver README, "Organizaciones:
  publicar y verificar".

- **La columna AVG en las tablas (2026-10-25)**: una tabla cuyo reglamento
  usa el goal average lo enseña entre DIF y la racha, en pantalla y en la
  imagen para compartir, con tres decimales (`10.357`). Con 0 en contra va
  `∞`; sin puntos, `—`. Lo pidió Alfredo; en ONEFA aparece en cuanto se aplica
  el Modo ONEFA. Cada renglón trae `goal_average` del backend, en `null`
  cuando el cociente no existe, porque JSON no lleva infinito. Para que la
  imagen no recortara a PUMAS FES ACATLÁN UNAM, PF, PC y DIF se angostaron
  6 px cada una. Verificado en el navegador con los datos de ONEFA de
  `desarrollo-local`: el reglamento de cada tabla iba simulado, porque ahí
  ONEFA todavía tiene el viejo. Se revisaron la tabla en escritorio y a 360,
  390 y 412 px, y la imagen de Centro, Nacional y 14 Grandes en publicación y
  en historia. En el teléfono la columna suma unos 50 px a tablas que ya se
  deslizaban (PD-36, remedido). Tres pruebas nuevas.

- **Modo ONEFA (2026-10-25)**: un botón en ⚙ competencia, solo en la liga
  ONEFA (id 13), que deja la rama configurada como juega ONEFA en 2026. Pone
  tablas por conferencia y por grupo sin tabla general; el desempate de su
  reglamento; Temporada regular, Cuartos, Semifinales y Final; quién clasifica
  en cada conferencia (14 Grandes, los 8 primeros de su tabla; Nacional, los 2
  primeros de cada grupo más los 2 mejores terceros, comparados por % de
  ganados y goal average); y el campeón de cada conferencia. Lo pidió Alfredo.
  Para que cupiera, el modelo ganó **una regla de clasificación por
  conferencia**: dos columnas nuevas en `phase_qualifications`
  (`conference_id`, `cross_tiebreakers`) y dos índices únicos parciales. Antes
  la regla era una por fase, y la de "8 de la conferencia" pintaba la barra
  también en Nacional. El botón solo se aplica sobre una rama sin fases ni
  títulos, en una sola sentencia; no le asigna fase a ningún partido, así que
  la quiniela no se mueve. En el panel, la clasificación de una fase es ahora
  una lista de reglas con su conferencia. Verificado así:
  - con ROLLBACK sobre la rama de ONEFA en `desarrollo-local`: la migración,
    el aplicar (4 fases, 2 reglas, 1 título; la segunda vez, bloqueado) y el
    editar y borrar reglas;
  - las barras de clasificación (8 en 14 Grandes; ninguna en la tabla de
    Nacional; 2 y dos terceros en sus grupos);
  - en el navegador con respuestas simuladas, porque ninguna cuenta de prueba
    administra ONEFA.

  Trece pruebas nuevas. La siembra de playoffs quedó como PD-40. Ver README,
  "Modo ONEFA" y "Clasificación: quién avanza".

- **La tabla de un grupo cuenta todos los juegos de cada equipo (2026-10-25)**,
  también los que jugó contra otros grupos. Lo pidió Alfredo con la Nacional
  de ONEFA: Norte, Bajío y Centro juegan entre sí, y la tabla de Norte
  ignoraba un Norte–Bajío porque `computeStandings()` solo contaba juegos
  entre dos equipos de la misma tabla. Ahora cuenta todo juego contra un
  inscrito en la rama (`eligibleTeamIds`), y la columna Grupo/Conf. muestra
  el récord dentro de la tabla, como una división de la NFL. Comparado en
  solo lectura sobre la rama de ONEFA en `desarrollo-local`: las dos tablas de
  conferencia salen idénticas (no hay juegos entre conferencias); en Norte y
  Bajío cambian los equipos que jugaron contra otros grupos, y Centro no
  cambia. Cuatro pruebas nuevas. Ver README, "El récord es el de toda la
  temporada, en cualquier tabla".

- **El desempate de ONEFA, como dice su reglamento (2026-10-25).** La app
  daba por hecho que ONEFA desempata "ganados → entre sí → diferencia de
  puntos". El reglamento 2024 (arts. 12 y 13) no usa la diferencia: con dos
  empatados manda el juego entre ellos y luego el goal average (anotados ÷
  recibidos); con tres o más, va primero quien les ganó en la cancha a todos
  los demás y, si nadie, el grupo entero se ordena por menos puntos en contra
  de la temporada, sin regresar al entre sí. Se agregó el criterio
  `goal_average`, un tercer modo de empate múltiple
  (`dominant_or_points_against`) y el preconfigurado "Le ganó a todos, o
  menos puntos en contra". Cinco pruebas nuevas; comparado en solo lectura
  sobre los 133 partidos de ONEFA de la rama `desarrollo-local`: cambia el
  orden en 14 Grandes y en Nacional, siempre como dice el reglamento. La rama
  de ONEFA en producción no se tocó: se elige al configurar su competencia
  (PD-14). Ver README, "Le ganó a todos o, si no, menos puntos en contra".

- **El Panel Admin va dentro del panel negro y ya cabe en el teléfono
  (2026-10-23)**, como Mi panel, Mis notificaciones y los paneles de liga y
  equipo. Las tarjetas y gráficas siguen en verde, igual que las de Mi
  cartelera sobre ese mismo negro. En un teléfono la página se iba de lado
  desde antes (692 px de contenido en una pantalla de 390): las seis pestañas
  no cabían, ni los botones de cada liga, ni las cifras de cada patrocinador.
  Ahora la barra de pestañas se desliza, como la del panel del equipo, y los
  botones y las cifras bajan debajo del nombre. Las reglas van con
  `.admin-panel` porque `.tab-bar` y `.admin-match-row` también las usan
  otras pantallas, que no se tocaron.
  Verificado en el navegador a 1280, 390 y 360 px en las seis pestañas: el
  ancho de la página es el de la pantalla en todas. Solo con `vite` y la API
  simulada desde Playwright: no se abrió con datos reales.

- **Cada sección del home tiene su botón de "Registrar…" (2026-10-22)**:
  Registrar liga, Registrar equipo, Registrar medio y Registrar tienda o
  proveedor. Se ven con sesión y sin ella. Sin sesión, te piden crear cuenta
  y, al terminar, te dejan en el formulario que querías, no en Mi panel. Los
  dos de organización llegan con el tipo ya elegido (`?tipo=`). El login ya
  leía un `location.state.from` que nadie le pasaba; ahora se lo pasan estas
  tres rutas, y Crear cuenta también lo lee. El porqué está en "Flujo de la
  app" del README.
  Verificado en el navegador a 1280 y 360 px, solo con `vite` y la API
  simulada desde Playwright: cuenta nueva → equipo; Crear cuenta → "Inicia
  sesión" → medio; código de verificación omitido → liga; con sesión, directo
  al formulario; un `?tipo=` inventado cae en la pregunta de tipo; y el
  "Iniciar sesión" de arriba sigue llevando a Mi panel. El botón de Google no
  se probó; usa el mismo destino que el correo.

- **Los botones "Registrar liga / equipo / organización" ya no se salen del
  panel en un teléfono (2026-10-22, cierra PD-35)**. Iban en el mismo renglón que el título
  "Organizaciones administradas" y no tenían cómo bajar: a 390 px se salían
  del panel negro y la página se podía mover de lado. Ahora bajan debajo del
  título cuando no caben. Como es `OrgLogoBar`, aplica también arriba de los
  paneles de liga, de torneo y de equipo. Verificado en el navegador a 390,
  700 y 1034 px: sin scroll lateral, y en escritorio queda igual que antes.

- **En Mi panel, tu % de aciertos va debajo del título "Mi cartelera"
  (2026-10-22)**, y no arriba, donde parecía suelto. `MiCartelera` lo
  recibe como hijo y lo pinta debajo de su título. Por eso ahora aparece
  cuando carga la cartelera, y si la cartelera no carga tampoco se ve, cosa
  que antes no pasaba. Verificado en el navegador con la API simulada.

- **Mis notificaciones va dentro del panel negro (2026-10-22)**, como Mi
  panel, las invitaciones y los paneles de liga y equipo. Antes era la única
  pantalla con sesión suelta sobre la cancha. Las tarjetas siguen en verde,
  igual que las de Mi cartelera sobre ese mismo negro. Verificado en el
  navegador a ancho de escritorio y de teléfono, solo con `vite` y la API
  simulada desde Playwright: no se abrió con avisos reales.

- **El visor ya trabaja desde la página de cada partido: cambia el marcador y
  teclea los totales a mano; el tesorero deja de ver "Editar partido"
  (2026-10-19)**. Cierra `PD-39`, que nació y se cerró ese mismo día. Empezó
  por el tesorero de la liga, que tenía "✎ Editar partido" en la página del
  partido porque bastaba con ser de la liga, y al abrirlo solo le salía "No
  tienes permiso sobre esta liga". Al revisarlo salió que **al visor le pasaba
  lo mismo, y en todas partes**: el servidor lo dejaba guardar un marcador,
  pero las tres pantallas que editan un partido (esa ventana, el panel de la
  liga y los partidos del torneo) cargaban antes la estructura de la liga, que
  pide `estructura`. Nació P0, por ser un hueco que nadie sabía que existía.

  **Lo que decidió Alfredo**, en una tanda de tres preguntas: el visor cambia
  marcador, estado, fecha, hora, sede y links, como dice su rol, y nada de lo
  que define al partido; teclea los totales a mano en la página Estadísticas
  del partido, junto a su captura por jugada ("es quien principalmente anotará
  las estadísticas de una liga"); y su panel de la liga le dice dónde está lo
  suyo en vez del error. El porqué está en "Los roles" y en "Estadísticas por
  jugada" del README.

  **Lo que cambió:**

  - `PUT /manage/matches/:id` rechaza entera, con 403, la petición de quien
    tiene `marcadores` sin `partidos` si trae un campo fuera de
    `CAMPOS_DE_MARCADORES` (`utils/orgRoles.js`, una lista de lo permitido).
    Hasta ese día el visor podía cambiar cualquier campo por la API.
    `ligaPuedePermiso` se exporta de `ownership.js` para esa pregunta.
  - `GET /manage/matches/:id/venues`, con `marcadores`: las sedes para la
    ventana del visor, sin leer la estructura de la liga.
  - Los totales a mano (`/players/matches/:matchId/stats`) piden
    `estadisticas` en vez de `marcadores`. Hoy los dos los tienen los mismos
    tres roles: nadie ganó ni perdió acceso.
  - `MatchForm` tiene un modo `limitToMarcadores` que enseña solo esos campos y
    manda solo esos. La página del partido le enseña "Editar partido" a quien
    tiene `marcadores`, y la ventana completa solo a quien además tiene
    `estructura` y `partidos`.
  - `MatchStatsModal` acepta los rosters de quien lo abre: la página
    Estadísticas le pasa los que bajó para la captura (nombre y número), porque
    el roster de la rama pide `estructura` del lado de la liga.
  - El panel de la liga ya no le pide el árbol a quien no administra la
    estructura: al visor le dice que lo suyo está en cada partido y al
    tesorero que es la cobranza. De paso, "Ver mi página" les apuntaba a
    `/ligas/`.

  **Verificado contra `desarrollo-local`.** `invites-roles.e2e.mjs` con 12
  comprobaciones nuevas —el visor cambia fecha, hora, sede y links; no cambia
  jornada, equipo ni publicar, y el 403 no guarda nada a medias; lee las sedes
  y teclea totales, y el tesorero no—: 185 OK y 0 fallas. `plays.e2e.mjs`: 76
  OK y 0 fallas. En el navegador, en un partido de esa suite: el visor abre
  "Editar partido" con solo sus campos y guarda un marcador (21 → 24); en
  Estadísticas teclea los totales de un jugador y el box score se actualiza
  solo; su panel enseña el aviso. El tesorero no ve "Editar partido" y su
  panel le señala la cobranza; el dueño conserva la ventana completa, y sin
  cuenta no se ofrecen los totales.

- **El botón Estadísticas del partido ya no se le enseña al público mientras
  no haya nada que ver (2026-10-19)**. Lo pidió Alfredo: salía en todo partido
  con rama y sus dos equipos, y quien llegaba de fuera abría una página que
  decía "Todavía no hay estadísticas de este partido". Ahora
  `GET /leagues/matches/:matchId` trae `has_box_score`: la misma cascada del
  box score dicha en SQL (`HAY_BOX_SCORE_SQL` en `utils/plays.js`, con los
  niveles sacados de `derivaBoxScore`). La vista pública pinta el botón si eso
  es verdadero **o** si quien mira puede capturar —el admin de la plataforma o
  un rol de la liga con `estadisticas`, la misma pregunta que
  `matchStatsRequired`—, porque el visor tiene que poder entrar antes del
  partido a presionar "Preparar partido". El porqué está en "Estadísticas por
  jugada" del README.

  **Verificado contra `desarrollo-local`.** En solo lectura, la consulta de
  HEAD y la nueva sobre los 219 partidos publicados: las 219 filas idénticas
  salvo la columna nueva, `has_box_score` igual a lo que da la cascada real
  (`fuenteDelBoxScore` + `boxScoreDerivado` / `boxScoreDeTotales`) en los 219
  —15 con datos—, y ~1 ms más por consulta. `plays.e2e.mjs` suma 8
  comprobaciones, una por estado de la cascada (sin nada, sesión reclamada y
  vacía, jugadas en `offense`, sesión buena nueva y vacía, devuelta a la
  primera, solo anotaciones, jugadas de una sesión que no es la buena,
  totales tecleados): 76 OK y 0 fallas. En el navegador: sin cuenta, el botón
  no sale en un partido sin datos y sí en uno con datos; el visor (`editor`)
  lo ve en el partido sin datos y llega al panel de captura; el tesorero de la
  misma liga no lo ve.

- **Recuperar la contraseña con un código por correo, y cambiarla cierra las
  sesiones abiertas (2026-10-17)**. Cierra el `PD-04`, uno de los tres P0, del
  lado del código: hasta ese día un admin de liga que olvidaba su contraseña se
  quedaba fuera, y con él su organización. **Desplegado el mismo día**
  (`ff73a8b`), pero apagado en producción porque Render no tiene Resend (ver
  abajo y `PD-38`).

  **Lo que decidió Alfredo:** un código de 6 dígitos por correo y no un link,
  porque se teclea en el mismo aparato donde está la app (en el celular, un
  link abre el navegador y no la app instalada), y que al cambiarla se cierren
  **todas** las sesiones abiertas. El resto salió de copiar la verificación de
  correo: 10 minutos, 5 intentos y solo cuenta el código más reciente. Lo nuevo
  es un tope de 5 códigos por hora por cuenta, porque un código adivinado ya no
  confirma un correo, entrega la cuenta entera. El modelo completo, con su
  porqué, está en "Recuperar la contraseña" del README.

  **Lo que cambió:** dos rutas sin sesión,
  `POST /auth/password-reset/request` y `/confirm`; una tabla nueva,
  `password_reset_codes`, y `users.password_changed_at`. El intento se gasta
  **antes** de comparar, en el mismo `UPDATE … WHERE attempts < 5` que revisa
  vigencia, y el cambio entero —contraseña, hora, correo verificado y códigos
  borrados— va en una sola sentencia. `authRequired` y `optionalAuth` rechazan
  el token firmado antes del cambio (regla pura en `utils/sesiones.js`, con
  caché en memoria de 60 s que el propio cambio actualiza). En el frontend,
  `PasswordResetForm` vive dentro de la tarjeta de "Iniciar sesión" y del modal
  de login que abre el concurso de predicciones, como la verificación.

  **Tres cosas que se arreglaron de paso**, porque estaban en el camino:

  1. `/notifications/check` y `/unsubscribe` verificaban el JWT a mano, sin
     pasar por el middleware: habrían aceptado un token revocado. Ahora usan
     `optionalAuth`.
  2. El código de verificación salía de `Math.random()`. Ahora sale de
     `crypto.randomInt`, igual que el de recuperación: es la misma función.
  3. El nombre del saludo de los correos no se escapaba. Cualquiera puede
     registrarse con el correo de otra persona, así que un `<a href=…>` en el
     nombre llegaba como link a una bandeja ajena, firmado por CFBAMX.

  **Verificado contra `desarrollo-local`:** una suite nueva,
  `recuperar-contrasena.e2e.mjs`, 38 OK y 0 fallas a la primera, con el
  backend en `EMAIL_TRANSPORT=log` (el backend cree que manda correos y no
  manda ninguno; la suite lee el código de la base). La prueba que importa:
  **veinte intentos simultáneos desde veinte IP consiguen exactamente cinco
  comparaciones** y la base registra cinco intentos, no veinte. También que el
  token entregado al cambiarla, firmado en el mismo segundo, no nazca
  revocado, y que un cambio escrito directo en la base saque el token sin
  pasar por la caché. Como `authRequired` está en todas las rutas con sesión,
  se corrieron también las otras seis: `invites-roles` 173, `predicciones` 35,
  `plays` 68, `billing-player` 40, `billing-league` 21 y `billing-multiliga`
  26, todas sin fallas. 8 pruebas unitarias nuevas (245 en backend). En el
  navegador, en escritorio y en celular: el flujo completo desde "Iniciar
  sesión" (código equivocado → "Te quedan 4 intentos", el bueno → entra al
  panel) y el modal de votar hasta el paso del código. Ahí no se canjeó porque
  al entrar emite el voto pendiente, y habría escrito un voto sobre un partido
  copiado de ONEFA.

  **Desplegado:** el CI pasó, y a los tres minutos Render ya respondía la ruta
  nueva. Eso dice además que las dos migraciones (tabla nueva, columna nula sin
  default) entraron, porque el backend solo escucha después de `initSchema()`.
  Ninguna sesión de hoy se cayó: `password_changed_at` nace nulo. Pero la ruta
  contesta **503**, porque a Render le falta al menos una de las dos variables
  de Resend. El `PD-04`, el README y ESTADO decían que ya estaban configuradas;
  y como la verificación de correo al registrarse usa el mismo interruptor,
  nunca corrió en producción. La pantalla lo dice tal cual en vez de pedir un
  código que no llega, y prenderlo es configuración, no código (`PD-38`).
  Vercel también desplegó: el bundle de producción trae "¿Olvidaste tu
  contraseña?".

- **La tarjeta pública del jugador ya no publica su historial de equipos
  (2026-10-17)**. Cierra el `PD-05`, que iba contra la regla 7: la tarjeta es
  de una temporada, no de una carrera. **Desplegado el mismo día**
  (`ff73a8b`): en producción `GET /players/:id/card` ya responde `team` y no
  `trajectory`.

  `GET /players/:id/card` ya no responde `trajectory`, sino `team`: el equipo
  con el que juega hoy (su membresía activa más reciente), o `null` si se le
  dio de baja de su último roster. De la base sale una sola fila, no el
  historial. La pantalla perdió la sección "Trayectoria" y su CSS, y la imagen
  para compartir recibe `team` en vez de `currentTeam`. El 404 de quien nunca
  estuvo en un roster de torneo sigue igual.

  **Verificado:** el SQL de HEAD contra el del árbol, sacado de los archivos y
  corrido en solo lectura sobre `desarrollo-local`, da el mismo equipo y el
  mismo 404 en los 72 casos reales (68 con tarjeta, 2 sin membresía y 2 ids que
  no existen). Ninguno tenía más de un equipo, así que el cambio es preventivo.
  Con un CTE que tapa `player_team_memberships` se simularon los casos que la
  base no trae (movido de equipo, dado de baja, dos rosters activos, baja y
  vuelta al mismo equipo): el equipo que se muestra no cambia, y la base
  entrega una fila en vez de dos. En el navegador, la tarjeta de un jugador de
  ONEFA, la imagen descargada con su equipo, y la de uno dado de baja, sin
  equipo.

  **Lo que salió al revisarla, y quedó abierto como `PD-37` (P0):** la tarjeta
  no mira `roster_public`. La de un jugador de una categoría con el roster
  privado —como nacen todas— es pública igual, y los ids son consecutivos.
  Alfredo la dejó para después, por ser un cambio estructural más grande.

- **Desempate de tres o más: nadie queda arriba de un empatado que le ganó, y
  los empatados se separan uno a la vez (2026-10-13)**. Regla de fondo para
  toda liga, decidida por Alfredo en dos pasos el mismo día. **Desplegado el
  mismo día** (`91958ef`): el CI pasó, y las 7 tablas publicadas con partidos
  (las cinco de ONEFA, LFA y PFL) salen en producción idénticas, renglón por
  renglón, a lo que calcula el motor con los datos reales, solo leyendo.

  **El bug:** Alfredo sospechaba que el reglamento predeterminado se imponía
  al que configuró para ONEFA. No era eso: en producción ONEFA tiene
  `["wins","h2h_wins","point_diff","points_for"]` en `restart`, idéntico al
  predeterminado, y el motor lo lee bien. El problema era el "entre sí" con
  tres o más empatados: contaba las victorias de cada uno contra todo el grupo
  aunque no se hubieran enfrentado todos, y el que no jugó quedaba en 0 como si
  hubiera perdido. En 14 Grandes, Leones UAMN (4-2, +7) iba 2º por encima de
  Borregos MTY (4-0, +125) y de Tigres (4-0, +80), a los que nunca enfrentó; en
  Nacional, Potros ITSON (3-1, +73) iba 8º debajo de Búhos (+62) y Frailes
  (+15). El modelo venía de FIBA y FIFA, donde los empatados de un grupo
  siempre jugaron todos contra todos, y las pruebas solo cubrían empates de
  dos.

  **La regla**, la de dos empatados aplicada par por par: si jugaron todos
  contra todos, el "entre sí" es la mini-liga de siempre; si no, solo puede ir
  primero quien no perdió con ninguno de los que siguen empatados (una
  derrota dentro de un círculo no cuenta), y entre esos decide el criterio
  siguiente. En modo `restart` sale uno a la vez y los demás vuelven al primer
  criterio. La primera versión de ese día solo saltaba el "entre sí" en un
  grupo incompleto; Alfredo encontró el hueco: Borregos CCM le ganó 27-24 a
  Borregos CEM, los dos 2-4, y la diferencia sacaba a CEM de un grupo de
  cuatro antes de que quedara a solas con CCM. La consecuencia, aceptada a
  propósito: las victorias se encadenan (si A le ganó a B y B a C, A va arriba
  de C aunque no hayan jugado).

  **Lo que cambió**, en `utils/standings.js`: el modo `restart` se resuelve en
  `rankOneAtATime` → `pickFirst` → `canGoFirst`, y `rankTable` separa la tabla
  por el primer criterio para que el último de cada empate conserve su
  `resolved_by`. El modo `sequential` solo cambia en que el "entre sí" se salta
  si no todos se enfrentaron. El tope de recursión pasó de 40 fijo a equipos ×
  criterios. La ayuda de los cinco criterios "entre sí" en el panel lo
  explica. El porqué, con las alternativas que se descartaron, está en "El
  entre sí con tres o más: nadie queda arriba de un empatado que le ganó" del
  README.

  **Verificado:** 7 pruebas nuevas (237 en backend). Con el motor de antes
  fallan cuatro; la de CCM y CEM en chico y la de la cadena pasaban de
  casualidad, porque la mini-liga vieja premiaba al que había jugado, y fallan
  con la primera versión del día, igual que la del anillo. Se comprobó con mutaciones que las pruebas
  atrapan contar un empate como "no se enfrentaron", que una derrota de
  alguien del círculo contra uno de fuera descarte al círculo entero, y que
  entre los candidatos se vuelva a empezar (un círculo dejaba de verse como
  círculo). Una prueba de la racha que no se tocó falló al pasar de 99
  partidos en el archivo: el ayudante escribía el día a mano ("2026-01-100") y
  ya usa fechas reales. El motor se corrió con los datos de producción, leídos
  en una sesión de solo lectura, en las 7 tablas con partidos (ONEFA, LFA,
  PFL). Contra lo publicado solo cambian las dos conferencias de ONEFA: en 14
  Grandes MTY 2º, Tigres 3º y UAMN 4º; en Nacional ITSON pasa de 8º a 6º, y
  Cardinals y Red Wolves intercambian 13º y 14º (Cardinals le ganó). Ninguna
  tabla contradice un juego entre empatados salvo el inevitable de cada
  triángulo (uno en Nacional y uno en Bajío). **No se abrió en el navegador**:
  la pantalla no cambió, solo el texto de ayuda que llega del API.

  En la misma revisión se confirmó para ONEFA que por ganados un 4-0 y un 4-2
  están empatados en el primer criterio: los separa el juego entre ellos o la
  diferencia, y las derrotas no entran.

- **Cada tabla de posiciones genera su imagen para compartir (2026-10-12)**.
  **Desplegado el mismo día** (`0db87a7`), a pedido de Alfredo y con los tres
  P0 abiertos: el CI pasó, el bundle de Vercel ya trae la imagen, y en el sitio
  público se generó la de la conferencia NACIONAL con los datos de producción
  (6 jornadas, cifras de tres dígitos en PF, PC y DIF), solo leyendo.

  **Lo que se construyó:** un botón "Generar imagen" junto a cada tabla de la
  pestaña Posiciones de la página pública del torneo —una imagen por
  conferencia o grupo, no una por rama—, en publicación y en historia, con
  Compartir y Descargar. Canvas 2D en el navegador, como las imágenes del
  partido, del jugador y del ranking; no toca el backend.
  `utils/standingsFormat.js` decide qué columnas lleva —todas las de la tabla
  en pantalla— y cómo se escribe cada cifra, y lo comparten la tabla y la
  imagen;
  `standingsShareCard.js` dibuja y `StandingsImageButton.jsx` es el botón.
  `drawImageContain` y `ellipsize` pasaron del ranking a `shareCardCommon.js`
  para no copiarlos una tercera vez. El porqué de cada decisión está en "La
  imagen para compartir" del README.

  **Verificado** en el navegador contra `desarrollo-local`, con las tablas
  reales: las dos conferencias de ONEFA (14 y 18 equipos), sus tres grupos y la
  general de LFA, en los dos formatos, en escritorio y en un teléfono de 375
  px; las marcas que los datos reales no traen (clasifica, comodín, empate sin
  resolver, empates, equipo sin logo, equipo sin jugar) con una copia alterada
  en la memoria del navegador, sin escribir en la base. La imagen del ranking
  de predicciones se sigue generando igual después de mover sus dos funciones.
  Pasan 230 unitarias del backend y 165 del frontend (13 nuevas). El botón
  Compartir no se ejercitó: abre el panel nativo del sistema.

  **Corregido el mismo día, a pedido de Alfredo:** la primera versión soltaba
  PF y PC en las tablas de conferencia para darle aire al nombre, como el
  teléfono. Al ver la imagen de la conferencia NACIONAL, Alfredo notó que el
  espacio sobraba, y era cierto: PUMAS FES ACATLÁN UNAM ocupaba unos 230 de
  los 360 px que tenía. Ahora la imagen lleva todas las columnas y el nombre ajusta su
  letra; se volvió a verificar en los dos formatos, con las dos conferencias y
  con el peor caso (empates, puntos, grupo y comodín a la vez), sin que se
  recorte ningún nombre real.

  **Lo que encontró correrlo:** las rayas de yarda del fondo se transparentaban
  por la tabla y parecían separadores de renglón; la fecha caía sobre una raya y
  se veía tachada; en la historia las cifras crecían hasta pegarse; y la pill de
  comodín de un equipo le quitaba ancho al nombre de todos. Los cuatro, con su
  arreglo, en el README.

  **Lo que salió al revisarlo, y no se arregló aquí:** en el celular la tabla
  de posiciones se desliza de lado, y la de conferencia en todos los anchos de
  teléfono, aunque el README dice que cabe (PD-36).

- **El panel del club tiene Playbook, junto a Staff (2026-10-08)**.
  **Desplegado el mismo día** (`2d88ce5`), a pedido de Alfredo y con los tres
  P0 abiertos: el CI pasó, Vercel publicó la pestaña y Render responde la ruta
  nueva (401 sin sesión, donde una ruta que no existe da 404).

  **Lo que lo pidió:** una pestaña donde los miembros del equipo suban imágenes
  de jugadas, vean las de los demás, les pongan título y las abran en pantalla
  completa. La ven el dueño, el coach y el administrador, y los tres pueden
  renombrar o borrar cualquier imagen, aunque no la hayan subido. Se pidió
  como un plan simple que después se ajusta.

  **Lo que se construyó:** el permiso `playbook` (dueño, administrador y coach
  de un equipo; ningún rol de liga), la guarda `teamPlaybookRequired` —que a
  propósito no deja pasar a la liga, porque administra también a los
  rivales—, la tabla `team_playbook_images`, `routes/playbook.js` y
  `TeamPlaybookSection.jsx`. Borrar una imagen borra también su archivo en
  Cloudinary. El porqué de cada decisión está en "Playbook del equipo" del
  README.

  **Verificado** contra `desarrollo-local`. `invites-roles.e2e.mjs` creció con
  la sección 15b —quién entra y quién no, que el coach renombre y borre lo que
  subió el dueño, que la imagen de otro equipo no se alcance cambiando el id,
  que el título vacío quede en NULL, y una subida **real** a Cloudinary que el
  administrador borra después— y con la comprobación de que eliminar un equipo
  se lleva su playbook: **173 ok, 0 fallas**. La carpeta `lifa-app/playbook`
  de Cloudinary quedó vacía al terminar. En el navegador, con cuentas de
  prueba sin rol de plataforma, en escritorio y en celular: subir una imagen y
  varias a la vez, la pantalla completa, ponerle, cambiarle y quitarle el
  título, borrar, y que el tesorero no vea la pestaña ni le pida nada a la API
  aunque escriba la ruta a mano. Pasan 230 unitarias del backend y 152 del
  frontend.

  **Lo que encontró correrlo:** la vista previa de la imagen salía rota
  (`ERR_FILE_NOT_FOUND`) en desarrollo. Las URLs locales se creaban en un
  `useMemo` y se soltaban en la limpieza de un efecto; el modo estricto de
  React desmonta y vuelve a montar cada efecto, así que la limpieza soltaba
  las URLs que la pantalla seguía usando. Ahora se crean dentro del mismo
  efecto que las suelta. Y una ventana baja dejaba el botón de Guardar abajo
  del borde del modal: la vista previa se encoge con la altura.

  **Lo que salió al revisarlo, y no se arregló aquí:** en un celular, el
  encabezado del panel —los botones de registrar liga, equipo y organización—
  ensancha la página de 360 a 503 px en todas las pestañas, no solo en esta.
  Ya pasaba antes del playbook. Es PD-35, P2.

- **El visitante sin logo de visitante se ve con su logo normal
  (2026-10-04)**.

  **Lo que lo pidió:** Alfredo subió unos partidos y los equipos que jugaban de
  visita salían con sus iniciales en la página del partido y en el calendario,
  aunque tenían escudo y nunca subieron un logo de visitante.

  **La causa:** el respaldo ya existía (`COALESCE(ta.away_logo_url,
  ta.logo_url)`), pero `COALESCE` solo se salta los `NULL`. Crear un equipo
  guarda `NULL` cuando no hay logo de visitante; **editarlo** guarda cadena
  vacía, porque `TeamForm` manda `''` y el `toNull()` de `PUT /manage/teams/:id`
  solo convierte `undefined`. Bastaba con editar el equipo una vez —por ejemplo,
  para subirle el logo normal— para que de visita saliera sin nada.

  **En producción** (censo de solo lectura, 2026-10-05): 18 equipos tienen esa
  cadena vacía y 17 sí tienen logo —los seis de PFL, siete de AFC, tres de NFL
  y GRIZZLIES—. Los 15 partidos que Alfredo subió la noche del 2026-10-04 (PFL,
  "High Impact Football", COLLEGE) tenían a todos sus visitantes así, y eran
  los únicos partidos publicados afectados.

  **El arreglo** se resuelve al leer (regla 4): `NULLIF(ta.away_logo_url, '')`
  en las cinco lecturas —el partido y la ficha de su visitante, el calendario
  de la categoría, el del torneo y la pizarra—. No se reescribe ninguna fila, y
  la cadena vacía se sigue guardando: es lo que manda "Quitar", y ahora
  significa lo mismo que `NULL`.

  **Verificado** contra `desarrollo-local`, en solo lectura, corriendo el SQL
  exacto de las cuatro consultas en su versión de `HEAD` y en la nueva. Con los
  datos reales devuelven exactamente lo mismo. Simulando dentro de la consulta
  a un visitante con cadena vacía (sin escribir ninguna fila), `HEAD` devuelve
  `''` y la nueva, su logo normal. En toda la tabla `teams` de esa rama cambian
  justo los 11 equipos con cadena vacía y logo. Pasan las 224 unitarias del
  backend. **No se abrió en el navegador**: el frontend no cambió, y ya pintaba
  la imagen en cuanto le llega una URL.

  **Lo que salió al revisarlo, y no se arregló aquí:** el Excel a nivel torneo
  más "Publicar todos" publica partidos sin `home_team_id`/`away_team_id`, y
  esos partidos no cuentan en la tabla de posiciones. Es PD-34: nació P0 y
  bajó a P1 con el censo de producción, que no encontró ninguno.

## Septiembre 2026

### Cambios

- **El balón cuenta los avisos que nacen con hora del pasado (2026-09-28)**.
  El modelo está en "Lo nuevo y el numerito del balón" del README.

  **Lo que lo pidió:** Alfredo entró al top 10 de ONEFA y el balón no se
  prendió, aunque el aviso sí estaba en su bandeja. Leído en producción, en
  solo lectura: el aviso (`round-rama-17-J:4`, 10.º de 36) tiene la hora del
  cierre de la jornada 4, el sábado 26 a las 19:00, pero empezó a existir al
  desplegar los avisos de predicciones el domingo en la noche. Su marca de
  "visto hasta" ya era posterior al cierre, así que nació "ya visto".

  **La causa es general, no del despliegue:** los avisos calculados llevan la
  hora de lo que pasó, no la de cuándo empezaron a existir, y la marca sola no
  distingue. Pasa también cuando se pospone el partido que detenía una
  jornada, cuando se corrige la fecha de un partido que ya tenía marcador o
  cuando se publica tarde un borrador. Ahora abrir la bandeja guarda además
  qué avisos calculados había (`users.notifications_seen_keys`), y uno que no
  estaba cuenta como nuevo aunque su hora sea anterior. Los de organización
  siguen solo con la marca.

  **Verificado** contra `desarrollo-local`: `predicciones.e2e.mjs` tiene un
  paso nuevo con el caso de la jornada que se destraba al posponer un
  partido. Con el código anterior falla (el balón en 0); con el nuevo pasa
  (35/35). `invites-roles.e2e.mjs` 141/141, y 224 unitarias del backend.

- **Los avisos de tus predicciones llegan a "Mis notificaciones"
  (2026-09-27)**. El modelo está en "Los avisos de tus predicciones" y "Cuándo
  terminó un partido: `gradable_at`" del README. **Desplegado el mismo día**
  (`1d531dd`), a pedido de Alfredo y con los tres P0 abiertos: el CI pasó,
  Vercel publicó y Render responde el ranking con `position`.

  **Lo que lo pidió:** quien solo predecía no recibía nada en su bandeja. Tenía
  que ir al calendario a ver si acertó y en qué lugar iba. Ahora llegan tres
  avisos, calculados al leer y sin tabla nueva: el resultado de cada partido
  que votaste, con cuánta gente votó igual; tu lugar al cerrar cada jornada,
  en el calendario y en tus quinielas, con hitos al entrar al top 10, al top 3
  o al 1.º y al perder el 1.º; y lo que te falta votar, 24 horas antes de la
  jornada.

  **Lo que se encontró al definirlo, y se arregló:**
  - **"Marcador final" salía a media partida.** Se guardaba con el primer
    marcador completo, y el organizador sube el parcial durante el juego: 3 de
    14 marcadores de ONEFA se capturaron así. Ahora sale cuando el partido
    terminó y tiene marcador (`gradable_at`), para lo cual `match_events` guarda
    también cuándo se le dio "Finalizar" (tipo nuevo `finished`).
  - **El ranking del calendario y el de la quiniela no excluían lo mismo.** Uno
    preguntaba por la etiqueta `SCRIMMAGE` y el otro por la fase. Se midió en
    producción (coincidían en las 1,778 predicciones) y se unificó a la fase.
    El orden, que estaba copiado en los dos, vive ahora en
    `utils/rankingPredicciones.js`.
  - **Un empate exacto salía como 3.º y 4.º** en un orden que la base no
    garantiza. Ahora comparte lugar (`position`), en la lista, en la imagen del
    ranking y en el aviso.

  **Verificación:**
  - `predicciones.e2e.mjs` (nueva, 28 comprobaciones) e `invites-roles.e2e.mjs`
    (141, ajustada al marcador final nuevo) contra `desarrollo-local`.
  - 25 unitarias nuevas en el backend y 7 en el frontend.
  - En solo lectura contra el concurso real de ONEFA, las 36 personas tienen
    los mismos puntos, aciertos, calificadas y total que en el ranking público;
    solo cambia un lugar, un empate exacto en el 33.º.
  - Recorrido en el navegador, a 1280 y a 390 px: la bandeja, "Ver ranking",
    que abre la pestaña del ranking (`?tab=ranking`, y `?rama=` en un torneo), y
    "Votar", que abre la jornada.

  **Lo que salió al correrlo:**
  - En la jornada 0 de ONEFA (un solo partido) varios quedaban empatados en el
    1.º, y a todos les decía "¡Vas 1.º!". Ahora dice "Compartes el 1.º lugar".
  - El cierre de la jornada quedaba debajo del resultado del partido que la
    cerró, porque tienen la misma hora; ahora va arriba.

- **El calendario se parte por jornada (2026-09-27)**. Con una sola cuadrícula
  de dos columnas, la jornada impar dejaba su último partido junto al primero
  de la siguiente (ONEFA trae 15 y 14 por jornada). Ahora cada tramo lleva un
  encabezado — "Jornada 3 · 18–19 SEP · 14 partidos" — que se queda pegado bajo
  la barra de arriba mientras se desliza por sus partidos. El porqué de cada
  decisión está en "Flujo de la app" del README.

  **Lo que salió al correrlo:** el sticky no pegaba en ninguna página pública,
  porque `.league-header-panel` recortaba la portada con `overflow: hidden` y
  eso lo volvía contenedor de scroll; pasó a `overflow: clip`. Y la Jornada 2
  de ONEFA salía partida en dos tramos: su último partido y un scrimmage
  arrancan a la misma hora exacta, y el backend ordena solo por fecha, así que
  el empate sale como caiga. El agrupador acomoda los empates hacia la jornada
  vecina (es el único caso en los datos). Verificado en navegador contra la
  rama `desarrollo-local`, en escritorio y a 390 px, en ONEFA y PROFESIONAL;
  7 pruebas nuevas en `matchDisplay.test.mjs`.

- **"Mis notificaciones": una bandeja por persona, y el push en pausa
  (2026-09-24)**. El modelo está en "Notificaciones: la bandeja y el push" del
  README; aquí va lo que cambió y cómo se comprobó. **Desplegado el mismo día**
  (commit `537f335`, de madrugada, aceptando la ventana entre Vercel y Render:
  solo afecta la lectura de notificaciones y la cartelera).

  **Lo que lo pidió:** el push estaba en producción a medias (salía casi nunca a
  tiempo y lo tenían 0 dispositivos) y se quería esconder sin perder la bandeja.
  Al separarlos salió que la bandeja tampoco servía: había una por
  organización, escondida detrás de una cuadrícula de logos, y el aficionado no
  tenía ninguna.

  **Lo que cambió:** una sola lista por persona que junta lo de sus
  organizaciones con lo que sigue; el numerito en el balón de la barra; "Seguir
  este partido" y "Seguir a {equipo}" en lugar de "Avisarme"; "Partidos que
  sigo" se fue a "Mi cartelera", que ya leía lo mismo; y el push quedó detrás
  de `PUSH_NOTIFICATIONS`, apagado si no existe. Esquema: `match_events`
  (marcador final y cambio de fecha o sede) y `users.notifications_seen_at`.

  **El hueco que se cerró de paso:** la bandeja del equipo se leía con `ver`, así
  que el coach y el editor de roster leían cargos y cuotas vencidas con nombres
  del padrón; la de la liga pedía `estructura`, así que el tesorero no veía el
  pago que le tocaba confirmar. Ahora cada tipo de aviso pide el permiso de su
  tema, y las dos rutas viejas se retiraron: esconder la pantalla no le quitaba
  al coach la API.

  **Dos bugs que solo aparecieron corriéndolo:** guardar las casillas de
  "Seguir" borraba y volvía a insertar el seguimiento, lo que reiniciaba "desde
  cuándo lo sigues" (ahora es `ON CONFLICT … DO UPDATE`). Y el balón decía 0 con
  avisos recién llegados porque Neon iba tres segundos adelante del reloj local;
  "ahora" pasó a ser la hora de la base.

  **Verificado** contra `desarrollo-local`: 19 unitarias nuevas en el backend y
  5 en el frontend; `invites-roles.e2e.mjs` con 138 comprobaciones (quién lee
  cada aviso, el balón por persona, el marcador final que le llega a quien
  sigue) y las tres de cobranza sin fallas; el cron con el push apagado
  (`partidos_error: null`); y un recorrido en el navegador, escritorio y 375 px:
  el balón con su número, la lista, el menú de "Seguir" sin canales, seguir y
  dejar de seguir sin que el navegador pida permiso. Abre `PD-33` y le agrega a
  `PD-02` lo que hay que arreglar antes de encender el push.

- **Dos links distintos: la entrega y la invitación con rol (2026-09-23)**.
  Cierra `PD-08`, `PD-30` y `PD-31`. El modelo está en "Dos links distintos:
  la entrega y la invitación con rol" del README; aquí va lo que cambió y cómo
  se comprobó.

  **Lo que lo pidió:** un equipo grande que quiere invitar a veinte
  entrenadores no podía, porque había un link vivo *por rol* y cada link de
  Coach mataba el anterior. Al definirlo salió que generar otro era la
  **única** forma de cancelar un link, así que quitar el borrado sin más
  habría dejado veinte links vivos para siempre (`PD-08`).

  **La invitación con rol**: se pueden tener las que hagan falta. Llevan una
  nota opcional de para quién (`invites.note`, columna nueva), hay una lista de
  pendientes en el panel de miembros con copiar, WhatsApp y cancelar, y el
  modal tiene "Invitar a alguien más" para sacar varios seguidos. Un
  administrador ve que hay un link de dueño pendiente, pero sin el link: copiarlo
  y usarlo sería ascenderse solo. Quien ya es miembro y abre un link recibe 409
  y el link no se gasta (`PD-31`, y el caso peor de la misma causa: un
  administrador que abría un link de Coach quedaba como Coach). Cambiar un rol
  es ahora un botón, `PATCH /organizations/:id/members/:userId`, con los mismos
  permisos que invitar; a un dueño no se le cambia desde ahí (ver `PD-32`).

  **La entrega**: sigue siendo una sola viva, y generar otra cancela la
  anterior. Abrir "Entregar perfil" ya no genera un link: enseña el que existe
  (`PD-30`), y "Generar otro" es un botón aparte que avisa. Entregado el
  equipo, la fila de la liga ya no ofrece ni el 🗑 de eliminar, que seguía
  apareciendo aunque el backend contestara 409.

  **Dos huecos que se cerraron de paso.** El claim de una entrega no revisaba
  si el equipo ya estaba entregado: con dos links vivos (un doble clic los
  deja), el segundo metía como dueño a quien lo tuviera después de la entrega,
  incluida la liga, que así llegaba al padrón. Ahora es 409. Y el admin de la
  plataforma podía mandarle un link con rol a un equipo sin entregar, lo que
  lo habría dejado "entregado" sin dueño. También 409: la primera persona de un
  equipo entra siempre por la entrega.

  **Lo que comparten**: los dos caducan a los 7 días. Se resuelve al leer
  contra `created_at` con `LOCALTIMESTAMP` (`utils/invitaciones.js`), sin
  columna ni migración de filas, porque `created_at` es TIMESTAMP sin zona y
  compararlo en JavaScript lo correría seis horas en una PC en México. Un link
  caducado dice que caducó, no que alguien lo usó. Y el link se gasta en la
  misma sentencia que da de alta a la persona: antes eran tres llamadas, y dos
  personas con el mismo link reenviado entraban las dos.

  **Verificación.** Unitarias 287 → 305 (11 del backend para la caducidad y la
  nota, 7 del frontend para "caduca en…"). `invites-roles.e2e.mjs` se reescribió
  por tipo de link y pasó de 59 a **122/0** contra `desarrollo-local`;
  `billing-multiliga.e2e.mjs`, la otra que entrega un equipo, **26/0**. En el
  navegador, contra la misma rama: "Entregar perfil" abierto dos veces enseña
  el mismo link (y el backend lo sigue dando por vivo), "Generar otro" pide
  confirmación y mata el anterior; dos links de Coach con nota en una vuelta,
  la lista de pendientes con los dos, cancelar uno sin tocar al otro, "Cambiar
  rol" de Coach a Editor de roster, un dueño que abre un link de coach ve "Ya
  eres parte… este link es para otra persona" y el link sigue en 200, y la
  fila de un equipo entregado ya sin 🗑.

- **Por qué una de las dos invitaciones de GRIZZLIES no sirvió, y un botón
  para mandarlas completas (2026-09-23)**. Alfredo invitó a dos personas como
  administradoras, antes de los roles. Una entró; a la otra le apareció
  "Página no encontrada".

  **La causa que se pudo probar:** hasta el 2026-09-20, el modal "Invitar
  administrador" **generaba un link cada vez que se abría** (en un
  `useEffect`), y el backend borraba cualquier otro link sin usar de la
  organización. Volver a abrir el modal para copiar el link otra vez mataba en
  silencio el que ya se había mandado. Se reconstruyó con un censo de solo
  lectura: la secuencia de `invites` termina en 16, y entre la invitación que
  sí se usó (la 10, del 15-sep, reclamada el 17) y la 16 (18-sep, todavía sin
  usar) **se crearon y se borraron cinco links**. Ese modal ya no genera nada
  al abrirse desde los roles.

  **Lo que no se pudo cerrar:** un link borrado así muestra "No pudimos abrir
  esta invitación" en panel negro. "Página no encontrada" sobre la cancha
  (reproducido en producción) sale cuando el link llega **sin su código**, por
  ejemplo cortado al pegarlo. Cualquiera de las dos pudo pasarle a esa persona.

  **Lo que se hizo:** un botón **"Enviar por WhatsApp"** en los dos modales de
  invitación, que abre WhatsApp con el mensaje y el link completo al final, en
  su propia línea. Y la nota del modal ahora dice la mitad que faltaba: generar
  otro link **del mismo rol** mata el anterior. Verificado en el navegador
  contra la rama de desarrollo: el link del mensaje es el mismo del campo y
  abre la invitación con su rol.

  **Lo que salió al verificarlo:** el modal de **"Entregar perfil"** (liga →
  equipo) sigue generando un link cada vez que se abre. Se comprobó: al
  reabrirlo, el link anterior desapareció de la base. Es `PD-30` (P1). Y un
  dueño que acepta por error el link de otra persona lo gasta: `PD-31` (P2).

  De paso se corrigió una suposición propia: en la primera revisión se le puso
  nombre a la segunda persona cruzando horarios de alta de cuentas, y no era
  ella. **La tabla `invites` no guarda a quién se le mandó un link**, solo
  quién lo creó y quién lo usó.

  **La invitación 16 se borró a mano en producción**, con autorización de
  Alfredo: era un link de Administrador vivo desde el 18-sep, sin usar, y nadie
  sabía quién lo tenía. El `DELETE` exigía id, organización, `used_at IS NULL`
  y el prefijo del token, dentro de una transacción que solo confirmaba si
  afectaba exactamente una fila. Afectó una. GRIZZLIES quedó sin links vivos,
  y los nuevos los genera su dueña.

- **PD-02 baja de P0 a P2: el cron corre poco, pero no hay nadie esperando el
  aviso (2026-09-23)**. Se midió antes de construir, que era lo acordado.

  **El cron externo de antes ya no existe.** Las llamadas de la pestaña Cron
  (8, 7, 5, 6 y 4 del 19 al 23 de septiembre) coinciden una por una, a la misma
  hora, con las corridas de `cron.yml`. El pendiente "falta apagar el cron
  viejo" se cierra sin hacer nada, y habría sido un error apagar algo a ciegas
  antes de medir. El único scheduler real pasa cada ~4 horas.

  **Con eso, los avisos de partido no llegan a tiempo** (solo lectura contra
  producción): de 29 partidos de ONEFA en 14 días, "próximo" salió en 0 y "en
  vivo" en 5. **Pero hay 0 dispositivos con push activado**, así que hoy eso no
  le llega a nadie, y un cron más preciso no le serviría a nadie. El diseño para
  cuando haga falta quedó escrito en `PD-02`: cron-job.org cada 14 minutos,
  solo viernes y sábado de 9 a 23 h, que es cuando juega ONEFA, para no gastar
  las horas de cómputo gratuitas de Neon.

  **Push sí funciona de punta a punta**, verificado en el navegador contra la
  rama de desarrollo: suscripción con endpoint real de FCM, `web-push` recibe
  201 y el service worker muestra la notificación. Lo más probable es que haya
  0 dispositivos porque la casilla de push viene desmarcada en el modal.

  **Y un defecto que salió al revisarlo**: si el navegador fallaba al
  suscribirse, `SubscribeButton` pintaba "push activado" con lo que la persona
  había marcado, mientras el backend guardaba que no, y seguía así hasta
  recargar. Ahora pinta lo que guardó el backend y, si push no quedó, lo dice
  en el modal. Si además la persona había marcado **solo** push, ya no se guarda
  una suscripción sin ningún canal: se le pide marcar la bandeja. Se verificó
  en el navegador con la falla simulada, en tres casos (push bien, push fallido
  con bandeja, push fallido sin bandeja), y la base cuadró en los tres.

- **Producción ya tiene respaldo propio, y el primero ya se restauró
  (2026-09-23)**: es el `PD-01`, el primer P0 de la lista nueva. Hasta hoy lo
  único era la restauración del plan gratuito de Neon, que cubre 6 horas. El
  diseño está en "Respaldos" del README; son dos capas porque cada una cubre
  lo que la otra no.

  **El archivo** (`scripts/respaldo-local.mjs`, cada 4 semanas en la
  computadora de Alfredo) protege de perder la cuenta de Neon. Los conteos y
  `pg_dump` comparten el mismo snapshot, así que la verificación compara
  números exactos. Con `--probar` lo restaura en una base temporal de
  `desarrollo-local`, compara tabla por tabla y la borra. Primera corrida: 44
  tablas, 3,897 filas, 1,663 predicciones, 0.3 MB, restaurado con exactamente
  las mismas filas. Se corrió otra vez desde el Programador de tareas para
  comprobar que funciona en ese entorno y no solo desde una terminal
  (resultado 0), y se verificó que no quedara ninguna base temporal.

  **Las ramas** (`.github/workflows/respaldo.yml`, cada lunes) protegen de un
  error propio, que es el riesgo realista, sin sacar datos de Neon: el repo es
  público y sus logs también. Nada caduca solo, a propósito: con GitHub
  apagando los workflows tras 60 días sin actividad, una expiración terminaría
  borrando todos los respaldos. Se probó contra una API de Neon simulada, en
  seis casos. La prueba destapó un falso fallo: `jq` en Windows escribe `\r\n`
  y los ids salían con un `\r` pegado. En Linux no pasa, y la prueba se rehízo
  con `jq -b`. Su primera corrida real esperaba una llave de API limitada al
  proyecto, y **ya corrió** el mismo día, a mano con `workflow_dispatch`: creó
  `respaldo-2026-09-23`, y en el log público no hay ninguna cadena de conexión
  ni contraseña (se revisó). Con eso `PD-01` salió de `docs/PENDIENTES.md`.

  Dos decisiones que no son obvias: `verify-full` y no `require` (en Windows,
  `libpq` no ve los certificados del sistema, así que el script le pasa los de
  Node), y los binarios de PostgreSQL 18 vienen del zip oficial de EDB, sin
  instalador, sin servicio y sin permisos de administrador.

- **El estado y los pendientes salen del README (2026-09-23)**: una revisión
  del proyecto completo al terminar de jubilar `teams.league_id`, comparando lo
  que el README decía con el código, GitHub y producción. No se tocó código.

  **Lo que el README ya no contaba bien:**

  - `DELETE /manage/teams/:id` seguía listado como pendiente en tres lugares,
    dos días después de cerrarse. "El visor no tiene pantalla propia" seguía
    abierto, y ya tenía dos. Cinco hallazgos de
    `panel-del-club-hallazgos.md` (H4, H5, H6, H9 y H10) seguían como
    "ABIERTO" y estaban cerrados.
  - La foto de avance, del 2026-09-20, ponía el día del partido al 50% aunque
    las estadísticas se construyeron ese mismo día. Los números se habían
    movido sin que nadie los actualizara: cuatro suites e2e (son cinco), 164
    unitarias en el backend (son 166), `db.js` con 1,706 líneas y 38 tablas
    (son 2,262 y 44). Y la regla 1 de `CLAUDE.md` decía que el `.env` local
    apunta a producción, cosa que dejó de ser cierta el 2026-09-19.

  **Tres huecos graves que no estaban en ninguna lista:**

  1. **No hay respaldo propio de producción.** Solo existe la restauración
     del plan gratuito de Neon, que cubre horas.
  2. **El cron de GitHub corre 5–8 veces al día, no 96.** Se midió con
     `gh run list`: 5, 8, 5 y 6 corridas del 19 al 22 de septiembre. Con eso,
     el pendiente "apagar el cron viejo" se volvió peligroso: el externo puede
     ser lo que hoy sostiene los avisos de partido.
  3. **No existe "olvidé mi contraseña".**

  También se midió que `/api/health` tarda **41.5 s** en frío, que `main` no
  tiene protección y que `npm audit` trae dos vulnerabilidades altas con
  parche que no rompe y que el README no mencionaba.

  **Lo que cambió:**

  - [`docs/ESTADO.md`](ESTADO.md) reemplaza la tabla de porcentajes por
    **niveles que se comprueban** (definido · construido · verificado · en
    producción · en uso). El porcentaje medía cuánto se construyó y no si
    sirve: la cobranza salía con 88% con cero movimientos en producción.
  - [`docs/PENDIENTES.md`](PENDIENTES.md) es la **lista única** de lo que
    falta, con un ID que no se reusa (`PD-01`…`PD-29`) y una prioridad
    (P0 · P1 · P2). Antes vivían en cinco secciones del README sin prioridad.
    El detalle de "Pendientes abiertos" se mudó allá sin repetirse; los
    encabezados del README se conservan como puntero, para que las
    referencias del código y de los documentos sigan llevando a algún lado.
  - "Pendientes conocidos" del README pasó a llamarse "Limitaciones
    aceptadas" y se quedó solo con lo que se decidió no resolver.
  - `CLAUDE.md`: el commit que cierra un pendiente borra su renglón, y **no se
    empieza un plan nuevo con un P0 abierto**.

  **Verificado**: las 287 unitarias pasan (166 + 121) y el CI del último push
  terminó bien. Las suites e2e no se corrieron, porque no se tocó código.

- **Borrar una liga ya no borra sus equipos, y `leagues.js` soltó
  `teams.league_id` (2026-09-22)** — es el último paso de jubilar esa columna.
  El modelo completo está en el README, "Jubilar `teams.league_id`".

  **Lo que tenía filo era el `ON DELETE CASCADE`**, no las lecturas. El daño no
  es perder el equipo: son las **13 tablas** que cuelgan de `teams(id)` también
  con CASCADE, y entre ellas están las dos que la regla 5 de `CLAUDE.md`
  declara inborrables más `club_members`, el padrón del club. Un
  `DELETE /admin/leagues/:id` —un `DELETE FROM leagues` pelón, sin una sola
  pregunta previa— se llevaba todo eso de **cada** equipo de la liga, incluidos
  los ya entregados que juegan en otras. Ahora es `ON DELETE SET NULL`: el
  equipo sobrevive y queda independiente, que es un estado que el modelo nuevo
  ya sabe leer sin tocar nada más — las dos guardas que usan la columna ya
  contemplan un equipo sin liga.

  **Las diez lecturas de `leagues.js` se mudaron a `league_teams`**: el
  respaldo por nombre de `GET /matches/:matchId`, `/all-teams`, `/:slug`,
  `share-meta`, `/categories/:id/matches`, `/:leagueId/tree` y los dos
  `home_league_name`. Tres no fueron reemplazo mecánico: "independiente" pasó a
  ser "no es miembro de ninguna liga"; `home_league_name` se **quitó** en vez de
  volverse plural, porque no lo pintaba nadie; y los logos del calendario ahora
  se buscan por `id` y solo después por nombre —antes solo por nombre, acotado
  a la liga de la categoría, así que un equipo **invitado** desde otra liga
  nunca encontraba su logo aunque el partido sí tuviera su llave.

  **Tres cosas que salieron al construirlo y no estaban anotadas en ningún
  lado:**

  1. **El relleno de `league_teams` llevaba días muerto.** El `INSERT` de
     `initSchema()` no filtraba los NULL, así que desde el primer equipo
     independiente reventaba contra el `NOT NULL` de `league_teams.league_id`;
     como cada migración corre en su propio `SAVEPOINT`, fallaba **entera y en
     silencio**, sin insertar tampoco las filas válidas. Dejó 44 equipos sin
     membresía en la rama de pruebas. Se quitó del arranque en vez de
     arreglarlo ahí: corriendo en cada despliegue le habría devuelto la
     membresía a todo equipo que una liga sacara de su roster a propósito —el
     mismo error que este `db.js` ya tiene documentado unas líneas arriba con
     `status = 'approved'` → `is_public`—. La reparación de una sola vez es
     `scripts/backfill-league-teams.mjs`, que simula por defecto.

     **Producción se salvó por el orden de los hechos**, y se comprobó con un
     censo de solo lectura antes de desplegar: **0 equipos con liga y sin
     membresía**, las cuatro ligas públicas cuadrando por las dos vías
     (33/33, 10/10, 7/7, 6/6) y 0 partidos sin llave de equipo. El relleno
     murió el día que se registró GRIZZLIES —el único equipo independiente— y
     después de eso no se creó ningún equipo de liga allá. Y no se puede
     reabrir: las dos únicas rutas que crean equipos mantienen `league_teams`
     al día, y ninguna hace `UPDATE` de `teams.league_id`.
  2. **Un signo de interrogación dentro de un comentario SQL es un parámetro.**
     `toPgPlaceholders()` cambia **cada** `?` del texto por `$n` sin mirar
     dónde está, así que un comentario en español con sus signos, escrito
     dentro de una consulta de `db.prepare()`, se vuelve un parámetro fantasma
     y el endpoint responde 500 con *"could not determine data type of
     parameter"*. Pasó en el respaldo por nombre de `GET /matches/:matchId` y
     **no lo atrapó nada**: las unitarias no ven una consulta que solo se arma
     al llamar al endpoint, y el chequeo de sintaxis del CI tampoco, porque el
     archivo es JS válido. Se encontró abriendo la pantalla en el navegador,
     que es exactamente lo que dice "Antes de dar algo por hecho". Ahora hay
     una prueba pura que recorre el `src/` buscando ese patrón
     (`tests/unit/sqlPlaceholders.test.mjs`) — 164 → 166 unitarias en el
     backend, y sí corre en el CI.
  3. **Hay una segunda arista que esta columna no tapa.** `SET NULL` salva al
     equipo, su organización, su padrón y su libro de cuotas, pero **no** el
     libro liga↔equipo: `team_ledger_entries.league_id` tiene su propia llave a
     `leagues` y también es `ON DELETE CASCADE`. Medido: antes sobrevivían 0 de
     5 movimientos y 0 de 1 equipos; después, 1 de 1 equipos y **0 de 5
     movimientos**. Queda abierta a propósito y anotada en "Pendientes
     abiertos" — decidir si una liga con movimientos simplemente **no se puede
     borrar** (`RESTRICT` + un 409 con motivo, como ya hace el borrado de
     equipos) es una decisión de producto, no una consulta que sustituir. En
     producción hoy no hay nada que perder por ahí: **0 movimientos** en los
     dos libros y 0 filas de padrón.

  **Verificado contra una rama de Neon y en el navegador.** Las cinco suites
  e2e en **21, 40, 26, 71 y 68 — 0 fallas**, idénticas a sus líneas base. Las
  285 unitarias pasaron (287 con las dos nuevas). Contra los datos reales,
  dentro de una transacción con `ROLLBACK` y `lock_timeout`: las cuatro ligas
  públicas devuelven **exactamente los mismos equipos** por las dos vías
  (33/33, 10/10, 7/7, 6/6), los 185 partidos publicados resuelven al mismo
  equipo que antes y sin abrir duplicados, la migración es idempotente
  —correrla dos veces no vuelve a tomar el `ACCESS EXCLUSIVE`— y al terminar no
  se había movido ni una fila. Los tres endpoints autenticados que ninguna
  suite cubre (`/tree`, `/:leagueId/roster`, `/tournaments/:id/teams`) se
  recorrieron aparte: 16 comprobaciones, incluida que sacar a un equipo del
  roster ahora también lo saca del panel. En el navegador: la página pública de
  ONEFA con sus 33 equipos, el calendario con 133 partidos y sus 266 logos sin
  una imagen rota, y la ficha de un partido — 0 errores en consola.


- **Un equipo ya le puede deber a varias ligas (2026-09-21)** — el README
  prometía desde el 2026-09-20 que "un equipo puede participar en torneos de
  varias ligas a la vez". Para el calendario y la tabla de posiciones ya era
  cierto; para el dinero no, y esto es lo que lo hizo cierto. El modelo completo
  está en el README, "Un equipo puede deberle a varias ligas".

  **El libro nunca fue el problema**: `team_ledger_entries` guarda
  `(league_id, team_id)` desde que existe. Lo clavado era todo lo que lo rodeaba
  —seis consultas del lado de la liga y las tres rutas del equipo— y siempre por
  la misma columna, `teams.league_id`, que solo admite una.

  **El bloqueador real resultó ser otro, y no estaba anotado en ninguna parte.**
  `POST /manage/leagues/:leagueId/teams` escribía `teams.league_id` y **no**
  insertaba en `league_teams`: esa fila solo aparecía en el siguiente arranque
  del servidor, por el backfill de `initSchema()`. Mientras la cobranza validaba
  con la columna vieja no se notaba; al cambiar de tabla, un equipo recién
  creado habría dejado de ser cobrable hasta el próximo deploy. Se arregló ahí,
  y eso es lo que vuelve a `league_teams` la fuente de verdad en vez de una
  copia que se repara sola.

  **Ninguna URL cambió, a propósito.** Las tres rutas del equipo aceptan la liga
  como parámetro opcional (`?league_id=` al leer, `league_id` en el cuerpo al
  escribir); sin él, con una sola liga se resuelve igual que antes, y con varias
  responde 400 pidiendo cuál en vez de adivinar. Así no se paga la ventana de
  incompatibilidad que sí tendría renombrar rutas (ver "Fase B").

  **Dos reglas pasaron de "por equipo" a "por liga"**, y la segunda era un bug
  latente de verdad:

  1. "Un pendiente a la vez" ahora es uno por liga — la bandeja de duplicados
     que esa regla protege es de cada liga.
  2. `withdraw-payment` buscaba *cualquier* pendiente del equipo
     (`WHERE team_id = ?`, sin liga). Con dos ligas, el equipo le retiraba a la
     A y el pago que desaparecía podía ser el de la B. No había fuga porque
     nadie tenía dos ligas todavía.

  **Una decisión que no es obvia**: la lista de ligas del equipo es la unión de
  `league_teams` **y** las ligas donde ya tiene movimientos. Sin la segunda
  mitad, una liga podría esconder una deuda sacando al equipo de su roster —el
  saldo seguiría en el libro (regla 5), pero el equipo dejaría de verlo—. La
  pestaña de esas cuentas dice "ya no estás en el roster, pero la cuenta sigue
  abierta", y esa liga ya no le puede generar cargos nuevos.

  **Verificado contra una rama de Neon y en el navegador.** Suite nueva,
  `billing-multiliga.e2e.mjs`, con un equipo en dos ligas: 26 ok, 0 fallas —
  incluidos los dos libros sin mezclarse, el 400 cuando no se dice la liga, el
  409 por liga y no por equipo, el retiro que no toca a la otra, y la deuda que
  sobrevive a que lo saquen del roster. Las otras cuatro suites siguen en 21,
  40, 71 y 68, que es donde una regresión habría salido. En el navegador se
  vieron los tres estados: dos ligas con pestañas y saldos que cambian al
  cambiar de pestaña, **una sola liga sin ningún selector** (idéntico a antes),
  y el aviso de la cuenta abierta con una liga que ya lo sacó.

- **Un equipo solo se elimina mientras nadie más lo administre (2026-09-21)** —
  `DELETE /manage/teams/:id` era un `DELETE FROM teams` pelón, sin ninguna
  pregunta previa, y el esquema encadena a los **dos** libros de dinero:
  `team_ledger_entries` por `team_id`, y `club_ledger_entries` vía
  `club_members`. Un clic destruía la cuenta liga↔equipo, el padrón del club y
  las cuotas de las familias — lo que la regla 5 de `CLAUDE.md` declara
  inborrable — y el diálogo solo advertía que los partidos perdían el vínculo.

  **El candado que se eligió es "¿lo administra alguien más?", no "¿ya tiene
  movimientos?"**, y el porqué está en el README. En corto: mientras el equipo
  es solo de la liga, el único historial que se destruye es el de la liga sobre
  su propio equipo, y nadie más tiene nada que perder ahí. Un candado por
  movimientos, en cambio, le habría prohibido deshacer un equipo que creó por
  error y al que ya le cargó algo — justo el caso donde solo se daña a sí misma.

  El candado es una línea: `orgTieneMiembros(req.team.organization_id)` → 409.
  Es la **misma** función que ya contestaba "¿se administra solo?" en el resto
  del modelo, así que no hay un segundo estado que pueda contradecirla. Y no
  necesita pestillo: una organización con miembros no puede volver a quedar
  vacía, porque `DELETE /organizations/:id/members/:userId` rechaza quitar al
  último (400) y rechaza quitar a un `owner` sin ceder antes el puesto (409).

  **El diálogo pasó a `TypeNameConfirmModal`**, el mismo patrón que este panel
  ya usaba para borrar un torneo o una rama — que destruyen menos. Ahora dice
  que se va la cuenta con el equipo, que los partidos pierden el escudo y no
  solo el vínculo, y que si lo que se quiere es que deje de participar, el
  botón es otro.

  **Verificado contra una rama de Neon y en el navegador.** Dos secciones
  nuevas en `invites-roles.e2e.mjs` (71 ok, 0 fallas; las dos de cobranza
  siguen en 21 y 40): que un equipo sin entregar **sí** se elimina *después* de
  que la liga le cargó $500 —y que su fila de `team_ledger_entries` se va con
  él—, y que uno ya entregado da 409 aunque **no** tenga ni un movimiento, ni
  para la liga ni para su propio dueño. Las dos mitades importan: la primera
  prueba que el candado no es por movimientos, la segunda que sí es por
  administración. En el navegador, contra el backend de pruebas, se vieron las
  dos pantallas: el modal nuevo con su confirmación por nombre, y el 409
  llegando al modal con el texto del backend.

  **Lo que este cambio NO toca**: `DELETE /admin/users/:id` sigue pudiendo
  vaciar una organización por detrás (`organization_members.user_id` es
  `ON DELETE CASCADE`), y con eso el equipo vuelve a ser borrable. Solo el admin
  de la plataforma puede provocarlo; queda escrito en el README.

- **Los dos botones de "sacar a un equipo" ya están documentados (2026-09-21)** —
  existían desde antes y nada decía en qué se diferencian, que es lo que hacía
  parecer que la plataforma decidía cosas que no le tocan. Sacar de la liga
  (`league_teams`) es el directorio; sacar del torneo (`branch_teams`) es la
  tabla de posiciones; eliminar es otra cosa. Ninguno de los dos primeros borra
  la fila de `teams`, así que los partidos ya jugados se siguen viendo con su
  escudo.

  Lo que hacía falta escribir es que **sacar del torneo también le borra el
  récord a los demás**: `computeStandings()` solo cuenta un partido si los dos
  equipos están en la tabla, así que quien le ganó pierde esa victoria. No es
  un bug — es el interruptor con el que cada liga decide si al que abandona lo
  deja en la tabla dando sus partidos por perdidos, o lo saca como si no
  hubiera jugado. Regla 10: la plataforma registra, la liga decide.

- **Los números de pruebas del README estaban desfasados (2026-09-21)** — decía
  228 (130 backend + 98 frontend) y **tres** suites e2e. Son **285** (164 + 121,
  medidas corriendo las dos suites) y **cuatro**: `plays.e2e.mjs` existe desde el
  2026-09-20 y el README nunca se enteró. `CLAUDE.md` sí traía los números
  buenos.

  De paso, eso abarata un pendiente: la nota del pase de lista decía que montar
  su árbol de datos sería pagar el mismo andamio dos veces. Ya no —
  `plays.e2e.mjs` lo construye y no cubre asistencia—, así que esa suite sería
  la quinta y solo le queda pagar lo suyo.

- **El bloque del día del partido ya está en producción (2026-09-20)** — los
  nueve commits de `dia-del-partido` pasaron a `origin/main` en fast-forward,
  `35b3616 → 868a31d`. Antes de empujar se confirmó contra el remoto que
  `origin/main` seguía donde decía el README y que no había nada en main fuera
  de la rama.

  **La ventana Vercel-antes-que-Render por fin se midió**, que es lo que este
  README venía describiendo sin números. Con reloj:

  | Momento | Qué se vio |
  |---|---|
  | `22:50:42` | push a `origin/main` |
  | `22:51:31` (+49s) | Vercel **ya servía** el build nuevo; Render seguía en `404` para `/api/plays/*` |
  | `22:52:02` (+80s) | Render vivo: `/api/plays/matches/1/capture` pasa de `404` a `401` |

  O sea: **el despliegue completo tardó 80 segundos** y la ventana duró entre
  31 y 80 (no se sabe el minuto exacto en que Vercel terminó, solo que a los
  49s ya estaba). "Una ventana de minutos" era pesimista, pero la ventana
  **existe** y el orden fue el previsto. Durante ella `/api/health` respondió
  `200` todo el tiempo: el backend viejo siguió sirviendo, que es justo el
  "degrada suave" que estaba escrito.

  **Verificado después**: `/api/plays/matches/:id/capture` responde `401`
  —existe y pide sesión—, la ruta pública de box score contesta
  `{"error":"Partido no encontrado"}` con `404` para un partido inexistente
  —está montada y corriendo—, y en Vercel el icono nuevo sale `200 image/png`
  con la etiqueta en el HTML y el manifest con sus dos iconos.

  **Lo que NO se comprobó desde fuera**: que `initSchema()` haya creado las
  tres tablas en la rama de producción de Neon. Que Render arrancara y
  `/api/health` conteste es evidencia —`initSchema()` corre al arrancar— pero
  no es prueba; eso se ve con una sesión con permiso `estadisticas`, o en el
  panel de Neon.

- **La app ya trae icono para instalarse en iPhone (2026-09-20)** — faltaba el
  `apple-touch-icon`, que es la única etiqueta que iOS mira: ignora los iconos
  del manifest, así que una app agregada a inicio salía con una miniatura de la
  página en vez de la marca. Android/Chrome nunca tuvo el problema.

  Va antes de desplegar por una dependencia, no por orden: la prueba pendiente
  del teléfono estrena la app instalada, y sin el icono esa prueba arranca con
  el defecto puesto.

  **El icono se rasterizó del `favicon.svg`**, no del banner `cfbamx.jpg`: el
  wordmark "CFBAMX" a 180 píxeles de ancho no se lee, y el favicon ya es la
  marca en cuadrado —balón amarillo sobre verde—. Dos decisiones que no son
  cosméticas y que conviene no deshacer:

  - **Sin las esquinas redondeadas del SVG.** El favicon trae `rx="12"`;
    copiarlo dejaría las cuatro esquinas transparentes, iOS las compone sobre
    **negro** y luego recorta su propia máscara encima. El PNG va a sangre y
    iOS redondea.
  - **Sin canal alfa** (`Format24bppRgb`), por lo mismo: cualquier
    transparencia que se cuele se vuelve negra en el teléfono.

  El balón queda con ~18% de margen, que aguanta el recorte de la máscara de
  iOS sin comerse las agujetas.

  **Verificado**: PNG de 180×180 sin alfa (3,052 bytes); `npm run build` lo
  copia a `dist/`; servido con `vite preview`, `/apple-touch-icon.png` responde
  `200 image/png` y `/manifest.webmanifest` responde `200
  application/manifest+json` con el JSON válido y las dos entradas de icono.
  **Verificado después en un navegador real, contra producción** (se hizo al
  final de la sesión, cuando se pudo destrabar Chrome): la etiqueta resuelve a
  `/apple-touch-icon.png`, el recurso carga `200 image/png` con 3,052 bytes y
  180×180 medidos por el navegador, el manifest sirve sus dos iconos, y —lo que
  importaba— **el pixel de la esquina mide `rgba(47,122,53,255)`**: verde
  opaco, alfa 255. El modo de falla que preocupaba, esquinas negras por
  transparencia colada, queda **descartado por medición**.

  **Lo que NO se verificó**: cómo recorta y pinta iOS ese PNG al agregarlo a
  inicio. Ningún Chromium en Windows contesta esa pregunta. Queda como tercer
  punto de la prueba del teléfono en "Pendientes abiertos", ya reducido a una
  mirada de un segundo.

- **El visor ya captura jugada por jugada, en la cancha y sin señal
  (2026-09-20)** — la pantalla que faltaba, montada sobre el backend de la
  entrada de abajo. `/partidos/:matchId/estadisticas` es el tercer botón del
  partido y se comporta como los otros dos: cualquiera ve el box score, y quien
  tiene `estadisticas` ve encima el panel de captura.

  **Se diseñó para un pulgar y con el partido enfrente**, que es la única
  restricción que manda aquí: son ciento veinte capturas seguidas, y un toque
  de más por jugada son dos minutos perdidos con la vista en el celular en vez
  de en el campo. Se escoge **por número** y no por nombre —es lo que se ve en
  la espalda del jugador—, el down derivado va grande y arriba para leerse de
  reojo, el reloj y la posición se preguntan **una vez por serie**, y la
  defensa vive detrás de un desplegable y solo en nivel completo. El botón de
  guardar **dice qué falta** en vez de quedarse gris: sin señal no hay a quién
  preguntarle, y un botón mudo en la cancha es una captura perdida.

  **La cola aprendió a acumular.** Es la diferencia más importante y la más
  fácil de romper: un pase de lista es el estado completo de un equipo y dos
  capturas de lo mismo son la misma, pero dos capturas de jugadas son la jugada
  7 y la jugada 8. Reemplazar ahí convertiría un partido entero en su última
  jugada, en silencio. Ahora el lote se une por `client_play_id`, y corregir
  algo que todavía no sube es nada más volver a capturarlo. Corregir o borrar
  algo que **ya** subió va por su propio pendiente, porque el lote no pisa lo
  que está del otro lado.

  Que la segunda pantalla entrara poniendo **tres despachadores y nada más** es
  la prueba de que la capa sin señal quedó en el lugar correcto: la
  persistencia, el backoff, el contador y el aviso al salir ya funcionaban.

  **La derivación del down vive ahora en los dos lados**, y es a propósito: la
  pantalla tiene que poder decir "2º y 6" en una cancha sin internet, donde no
  hay a quién preguntarle. En vez de fingir que se comparte un módulo entre los
  dos paquetes, hay una prueba que **cruza** las dos copias y falla si se
  separan — el mismo trato que ya tenían `matchScope.js` y las zonas horarias.
  La acreditación de la NCAA **no** se copió: vive una sola vez, en el backend,
  porque el box score se lee de allá.

  **Verificado con el modo avión prendido** contra la compilación real (`vite
  preview`, no el servidor de desarrollo): preparar con señal, apagarla,
  capturar, **recargar**, capturar más, encenderla y comprobar que subió todo
  una sola vez — 0 duplicadas y 0 participantes huérfanos en la base. El down
  se derivó sin señal y recargar sin señal no devolvió la pantalla al estado
  preparado, que era el bug número 3 del pase de lista y aquí no se repitió.

  **Dos bugs que solo aparecieron capturando de verdad en el navegador:**

  1. **`Number(null)` es 0, y aquí eso miente.** El down, la distancia y la
     yarda son opcionales y llegan vacíos casi siempre; pasarlos por `Number()`
     sin filtrar convertía "no se capturó" en **yarda 0** —la línea de gol— y
     en "0 por ganar". La pantalla anunciaba **"1º y gol" con la jugada
     capturada en media cancha**. Es la misma familia que el `yards_gained NOT
     NULL` de la entrada de abajo: un hueco que se vuelve un número con cara de
     verdadero. Un cero que alguien sí capturó se sigue respetando — la yarda 0
     existe y "4º y 0" también.
  2. **"Down desconocido — algo no se capturó" en una serie recién abierta.**
     No saber el down todavía y haberlo perdido son cosas distintas: una serie
     vacía no sabe nada porque nadie ha capturado nada. Gritarle una falsa
     alarma en amarillo al visor que acaba de abrir la pantalla es justo el
     momento en que menos sirve. Ahora dice "Empieza la serie", y el aviso se
     guarda para cuando la cadena de verdad se rompe.

  Lo que **no** está verificado, dicho de frente: un teléfono de verdad, y un
  partido completo capturado por una persona. Ciento veinte jugadas seguidas,
  sin poder pedir repetición, es donde se va a ver si la jugada mínima es de
  verdad mínima — y eso no lo contesta una pantalla abierta en el escritorio.

- **Las estadísticas por jugada ya se guardan y se leen (2026-09-20)** — el
  backend. Es el primer pendiente del bloque del día del partido, y ya no lo
  bloqueaba nada de plataforma: la capa sin señal está debajo y el `PUT` del
  pase de lista dejó demostrado el patrón.

  **La jugada es el átomo y el box score se deriva de ahí.** No es la opción
  barata y se eligió a propósito: es lo único que responde "quién anotó", que
  es lo que la hoja de visoría necesita y lo que las 16 columnas de
  `player_match_stats` nunca van a poder contestar. Yardas, intentos,
  porcentajes y líderes no se guardan: se suman (regla 4).

  **Tres tablas.** `match_capture_sessions` reclama el partido y declara el
  nivel; `match_plays` es la jugada; `play_participants` es quién la hizo y con
  qué papel. Los tres niveles de captura —`scoring`, `offense`, `full`—
  escriben **las mismas filas**: una liga que arranca capturando solo
  anotaciones y en dos temporadas llega a captura completa no migra nada, sus
  jugadas viejas se quedan como están y las nuevas traen más participantes. Eso
  es lo que compra tener los participantes en tabla aparte.

  **El nivel no es una preferencia, es un dato del que depende cómo se lee ese
  partido.** Un partido capturado en `scoring` tiene jugadas —las ocho que
  anotaron— y derivar un box score de ahí diría que el equipo entero corrió 80
  yardas en todo el partido: un número falso con cara de verdadero, que es la
  peor clase. Por eso la cascada pregunta por el nivel y no solo por "¿hay
  jugadas?", y por eso `source` y `capture_level` viajan siempre en la
  respuesta.

  **Un partido tiene un box score, no dos.** Si hay una sesión buena con nivel
  que derive, sale de las jugadas; si no, sale de `player_match_stats`, que
  pasa a ser la captura por totales. Nunca se mezclan, nunca se suman entre sí
  y nadie copia lo derivado dentro de la otra tabla. Las dos ramas salen con
  los **mismos nombres** —los de SportsML— así que la pantalla las lee igual:
  la tabla de equivalencias de veinte líneas que se había dejado escrita "para
  el día que haga falta" es lo que hace eso posible, y no tocó una sola
  columna.

  **El down no se captura, se deriva.** Dentro de una serie, sabiendo dónde
  empezó y cuántas yardas ganó cada jugada, se sabe en qué down va. La pantalla
  mostrará el derivado y dejará corregirlo: el visor no captura el down, lo
  desmiente cuando se desvía. Cuando la cadena se rompe —una penalización o un
  cambio de posesión que nadie anotó— la jugada sale con el down en blanco y
  marcada, en vez de inventar un quinto down.

  **Las reglas de acreditación son las de la NCAA y están escritas.** ONEFA
  juega con reglas NCAA, así que no hay que inventarlas: una captura **no** es
  intento de pase —se le carga al pasador como acarreo con la pérdida, al revés
  que en la NFL— y se parte entre quienes la hicieron, media para cada uno; una
  conversión de dos puntos no entra en los totales individuales. Las tres
  tienen prueba propia, con el porqué escrito encima, porque son exactamente lo
  que alguien va a "arreglar" más adelante creyendo que encontró un bug.

  **Reenviar el mismo lote es gratis**, que es la promesa entera del modo sin
  señal: la identidad de una jugada es el `client_play_id` que nace en el
  celular, y el envío hace `ON CONFLICT DO NOTHING`. No `DO UPDATE`, y la
  diferencia importa: una jugada que la liga ya corrigió no puede volver a
  quedar como estaba porque el teléfono del visor recuperó la señal tres horas
  tarde. Corregir tiene su propio endpoint.

  **Nunca se descarta lo capturado.** Un segundo capturista recibe 409 y tiene
  que decir explícitamente que toma el control; hacerlo cierra la sesión
  anterior pero no borra sus jugadas. Y un lote que llega sin sesión —alguien
  capturó sin haber reclamado el partido— no se rechaza: se le abre una propia,
  que nace no autoritativa si ya había otra. Cuál de las dos es la buena lo
  decide una persona, no la plataforma (regla 10).

  Permiso nuevo, `estadisticas`, con el mismo reparto que `asistencia`: dueño,
  administrador y visor de la liga. Se mantiene aparte y no dentro de
  `asistencia` porque son dos trabajos de tamaños muy distintos —cuarenta
  marcas contra ciento veinte jugadas— y una liga va a querer poder dar el
  primero sin el segundo. El box score **sí es público**, a diferencia de la
  asistencia: es el resultado deportivo, que es justo lo que un torneo publica.

  **Verificado el 2026-09-20** contra una rama de Neon: 33 pruebas unitarias
  nuevas para la aritmética de la NCAA y 68 comprobaciones de punta a punta
  (`backend/tests/plays.e2e.mjs`) para lo que ninguna prueba unitaria alcanza
  —la idempotencia vive en un `ON CONFLICT` de Postgres, no en JavaScript.

  **Y un bug que solo apareció corriéndolo.** El `PUT` que corrige una jugada
  borraba sus participantes y los volvía a insertar en la **misma sentencia**.
  Los CTE de Postgres comparten un snapshot, así que el `INSERT` veía las filas
  viejas todavía presentes, su `ON CONFLICT` no insertaba nada, y después el
  `DELETE` se las llevaba: la jugada quedaba sin ningún participante. No
  fallaba, no avisaba, y el 200 se veía igual de bien. Se arregló con el patrón
  que el `PUT` del pase de lista ya tenía escrito y que aquí no se había
  seguido: los dos CTE que escriben tocan la misma tabla pero nunca la misma
  fila.

  Un cambio sobre lo que el README tenía escrito: `yards_gained` quedó
  `NOT NULL` en vez de nulable, por lo que la propia sección dice tres párrafos
  más abajo —*cero es un valor, no un hueco*—. Un NULL ahí se suma como cero al
  derivar, y entonces "no se capturó" y "no avanzó" dejan de distinguirse.

- **La app ya abre y captura sin señal (2026-09-20)**: la capa que "Capturar sin
  señal" pedía como requisito, no como mejora. Muchas canchas no tienen
  internet, y una captura que exige conexión no se usa: se vuelve al papel en el
  segundo partido. Su primer consumidor es el pase de lista; la captura por
  jugada, cuando llegue, monta encima sin tocar nada de esto.

  **Se prepara con señal y se captura sin ella.** Un botón —**Preparar
  partido**— baja el partido, el roster vigente a esa fecha y **la pantalla
  misma**. Es una descarga explícita y no un cache oportunista, y la diferencia
  es quién se entera del problema y cuándo: el cache oportunista falla
  exactamente cuando importa, porque el visor que nunca abrió esa pantalla con
  señal llega a la cancha sin nada y ahí ya no hay forma de avisarle. Una
  descarga que se pide se puede verificar en el estacionamiento.

  **El service worker no cachea `/api/`, y es una decisión.** Una respuesta de
  API servida desde el cache HTTP se ve idéntica a una recién traída. Los datos
  van a IndexedDB, donde la pantalla sabe **de cuándo son** y lo dice — que es la
  diferencia entre pasar lista contra un roster de hace tres semanas sin
  enterarse, y saber que eso es lo que estás haciendo.

  **La cola fusiona en vez de acumular.** Dos capturas del mismo pase de lista
  no son dos cosas que subir: son la misma, y gana la última. Es consecuencia
  directa de que el `PUT` reciba la lista completa — con un endpoint por jugador
  habría que subir cuarenta llamadas en orden y aguantar que la número 19 falle.
  **Nada se descarta nunca**: lo que falla se pospone con espera creciente, y lo
  que se rinde después de ocho intentos sigue en la cola, visible, con un botón
  de "Reintentar ahora". La regla 10 otra vez — la plataforma no tira un dato
  por su cuenta.

  **Lo que vive solo en el teléfono se dice en voz alta.** Mientras no suben,
  las capturas viven en un solo lugar: si alguien borra los datos del navegador
  o pierde el teléfono, se perdieron. Es el mismo riesgo que la hoja de papel
  que esto sustituye, no uno nuevo — pero la pantalla lo dice con un contador
  rojo y el navegador avisa al intentar salir. Lo que convierte esto en una
  pérdida no es que el dato viva en el teléfono, es que nadie se entere de que
  todavía vive ahí.

  **Tres bugs que solo se vieron corriéndolo**, los tres con el modo avión
  prendido y ninguno leyendo el código:

  1. **`Vary` hacía que el cache no encontrara lo que él mismo guardó.** Vite
     emite sus scripts con `crossorigin`, el navegador los pide con cabecera
     `Origin` y el servidor contesta `Vary: Origin`; el service worker los había
     guardado sin `Origin`, y `caches.match` respeta `Vary`. Resultado: la
     navegación salía del cache, el JavaScript no, y la app abría **en blanco**.
  2. **Los chunks de `lazy()` no están en el DOM.** La lista de lo que hay que
     guardar salía de `script[src]`, que no ve lo cargado con `import()` — y
     cada página de esta app es justo eso. El visor preparaba el partido,
     llegaba a la cancha y la app se moría pidiendo un chunk que nadie guardó.
     Ahora la lista sale de `performance.getEntriesByType('resource')`.
  3. **Recargar sin señal devolvía la pantalla al estado preparado.** La captura
     seguía a salvo en la cola, pero el visor la veía desaparecer y volvía a
     marcar sobre una base vieja. Lo que está en la cola manda sobre lo que
     trajo el servidor, hasta que suba.

  **Y un bug viejo que solo ahora tenía consecuencias: quedarse sin señal
  cerraba la sesión.** `AuthContext` borraba el token ante **cualquier** fallo de
  `/auth/me`, incluido "no llegué al servidor" — así que el visor abría la app en
  una cancha sin internet y la app lo sacaba, justo donde más falta le hacía
  estar dentro. Ahora `api/client.js` marca el error (`err.offline`) para
  distinguir "el servidor dijo que no" de "no llegué al servidor", y la sesión
  solo se cierra con lo primero. La última respuesta de `/auth/me` se guarda para
  abrir sin señal sabiendo quién eres; el token ya duraba 7 días.

  **Verificado contra la compilación real** (`vite preview`, no el servidor de
  desarrollo: en `dev` no existen los `/assets/` con hash, que es justo lo que el
  service worker sirve cache-first). La receta completa, de punta a punta:
  preparar con señal → modo avión → recargar (la app abre, 9 jugadores, **sesión
  viva**) → pasar lista → recargar otra vez (lo capturado sigue ahí) → marcar uno
  más → volver la señal → la cola se vacía sola y las 8 filas llegan a Postgres,
  **sin una sola duplicada**. El aviso al salir con capturas pendientes también
  se disparó, dos veces, sin que nadie lo pidiera.

  **Lo que este montaje NO prueba**, dicho de frente: un teléfono de verdad.
  Chromium con el modo offline de Playwright apaga la red, pero no mata la
  pestaña, no se queda sin batería y no tiene al administrador de memoria de
  Android cerrando la app a media captura. Eso es lo que `manifest.webmanifest`
  existe para mitigar, y no está verificado en hardware.

  De paso, `vite preview` quedó con su proxy a la API y el backend acepta el
  puerto 4173 en local. Faltaba, y el síntoma no se parecía a la causa: los GET
  pasaban —el navegador no manda `Origin` en una petición del mismo origen— y el
  `PUT` del pase de lista devolvía 500.

- **El pase de lista, encima de la misma lista (2026-09-20)**: la segunda mitad
  de "Roster público y pase de lista", y con ella el día del partido ya tiene
  sus dos primeras piezas corriendo. El visor estrena lo suyo: entraba al panel
  de la liga con casi todo apagado y ahora tiene una pantalla que es **su**
  trabajo.

  **No son dos pantallas ni dos botones.** Quien llega de fuera ve el roster;
  quien tiene el permiso `asistencia` ve la misma lista con el pase de lista al
  lado. Por eso la pantalla se mudó de la rama al **partido**
  (`/partidos/:matchId/equipos/:teamId/roster`): la asistencia es a un partido,
  y un roster suelto no tiene a qué marcarle nada. Del lado del backend eso es
  una sola consulta —`rosterDelPartidoSql`— que sirve a las dos superficies y
  solo cambia las columnas que deja salir. Dos consultas parecidas acabarían
  enseñando dos listas distintas el día que una se toque y la otra no.

  **Dos estados, y un tercero que no se guarda.** `present` y `absent` son los
  únicos valores de `match_attendance`; **sin pasar lista** es la ausencia de
  fila. Si el visor no llegó, nadie faltó — guardar solo dos estados obligaría a
  inventar uno para los partidos que nadie capturó, y la liga acabaría
  castigando a quien no debía. El acumulado reporta las tres cifras por
  separado, sin porcentaje y sin veredicto: la plataforma registra la actividad
  y el criterio de elegibilidad es de la liga (regla 10).

  **El `PUT` recibe la lista COMPLETA de un equipo**, no un jugador a la vez. Un
  pase de lista se hace de un jalón y con la cancha enfrente; cuarenta llamadas
  sueltas dejan la mitad capturada cuando se cae el internet del campo. Recibir
  la lista entera lo vuelve idempotente de nacimiento —lo que pide la cola de
  "Capturar sin señal"— y es además **cómo se desmarca a alguien**: quien no
  viene en la lista vuelve a "sin pasar lista". Va en **una sola sentencia** con
  CTEs, por la regla de que una transacción no se reparte entre varias llamadas:
  el `DELETE` se queda con quien no viene y el `INSERT … ON CONFLICT` con quien
  sí, y nunca tocan la misma fila.

  **Tolera que el roster haya cambiado entre la captura y el envío**, que es el
  caso real de una cola offline: un jugador que ya no está en el roster se
  ignora en silencio en vez de reventar la petición entera con un error de llave
  foránea. Eso mismo impide marcar a alguien del equipo rival.

  **Un hallazgo que cambió el modelo: `start_date` y `end_date` no significan lo
  mismo.** El plan decía "el roster vigente a la fecha del partido", que leído
  literal es filtrar por las dos fechas. Pero `end_date` es un **acto** —alguien
  dio de baja a esa persona ese día— y `start_date` es **cuándo se tecleó la
  fila**: nace con un `DEFAULT` y ninguna pantalla la pregunta nunca. Filtrar
  por ella sería tratar "el día que lo capturamos" como "el día que llegó al
  equipo", y aquí el roster se captura tarde: una liga que lo sube en noviembre
  vería la lista **vacía** en todos los partidos anteriores y no podría pasar
  lista en ninguno. Se filtra solo por `end_date`, y aparece siempre quien ya
  tenga fila de asistencia en ese partido — sin eso, dar de baja a alguien
  borraría de la pantalla una marca que sigue viva en la base.

  **`asistencia` es un permiso de liga y solo de liga.** Dueño, administrador y
  **visor** lo traen; el tesorero no. El equipo **lee lo suyo** —incluido el
  coach, que es quien necesita saber a quién le falta antes de que sea tarde— y
  eso cae en `ver`, la línea base, porque la asistencia es del dominio torneo
  como el roster. Nunca la del rival. Y no hace falta un "actuar como visor": el
  emprendedor que registró la liga ya trae el permiso en su rol de dueño.

  **La asistencia no es pública**, ni marcada ni sumada, encienda la categoría
  lo que encienda: son faltas de gente que en buena parte es menor de edad. La
  consulta compartida lo garantiza por construcción — las columnas de asistencia
  solo salen si se piden, y el default es el de la pantalla pública.

  **Verificado contra la rama de Neon y en el navegador**, con los tres papeles
  y sobre un roster real de ONEFA con sus casos feos:

  - El corte por fecha funciona: el jugador dado de baja el 10 de septiembre
    aparece en el partido del día 3 y desaparece del día 11 en adelante. Y la
    fecha se corta en hora de México — el partido guardado como
    `2026-09-04T00:00:00Z` **es del día 3**, no del 4.
  - Los cinco casos del `PUT`: marcar, reintentar el mismo envío (idempotente,
    cero escrituras de más), corregir, mandar un jugador del otro equipo (se
    ignora, `ignoradas: 1`) y mandar la lista vacía (borra lo que había).
  - Las cuatro fronteras: el coach ve **solo su equipo** y sin botones; marcar
    le da 403; el acumulado del rival, 403; un partido de otra liga, 403.
  - El acumulado cuenta bien a quien llegó o se fue a media temporada: el dado
    de baja sale con **1 convocable**, no con 9, así que no arrastra ocho faltas
    de partidos que no le tocaban.
  - En celular el renglón se parte en dos y los dos botones se van a una línea
    propia — que es donde esto se va a usar de verdad, con el partido enfrente.

  **Un tropiezo que vale anotar**: a media sesión resultó que había un backend
  viejo corriendo con `node --watch`, reiniciándose en cada edición y peleando
  por el 4000 con el que sí estaba sirviendo. Es exactamente la regla 2 de
  `CLAUDE.md`, y se nota como peticiones que dejan de responder sin causa
  aparente. Se mató y se levantó uno solo antes de dar nada por bueno.

- **El roster ya se publica, y la foto tiene dos llaves (2026-09-20)**: es la
  primera mitad de "Roster público y pase de lista", decidida ese mismo día, y
  con ella el proyecto estrena **la primera superficie pública donde se ve
  quién juega**. Hasta aquí las públicas eran liga, torneo, calendario, partido
  y la tarjeta del jugador: ninguna decía quién está en un roster.

  **La decisión se toma al crear la categoría**, que es cuando significa algo:
  una categoría *es* un corte de edad y de nivel, así que quien la está creando
  sabe en ese momento si está armando la Infantil o la Mayor. Dos columnas
  nuevas, las dos **apagadas por default** — `categories.roster_public` y
  `categories.roster_photos` —, y la pregunta viene con la recomendación de
  CFBAMX escrita en la pantalla: si la categoría es de menores, déjala privada.
  Va como recomendación y no como candado por la regla 10: la liga conoce su
  torneo y sus familias. Lo que sí hacemos es que el default sea el que no
  lastima a nadie si la pregunta se contesta a las prisas.

  **La foto necesita que las dos partes estén de acuerdo**, y la asimetría es
  el punto: `branch_teams.show_photos` deja que un equipo **apague** la suya
  aunque la categoría la permita, y **nunca** encenderla si la categoría la
  dejó apagada. Nace NULL —"sigue a la categoría"— para que un equipo que no
  tocó nada no bloquee a su liga. Así la liga puede publicar un programa de
  mano sin perseguir a veinte equipos, y el equipo conserva el veto sobre las
  caras de sus jugadores. `PUT /players/branches/:b/teams/:t/photos` es la
  **única guarda del proyecto que deja fuera a la liga a propósito**: si la
  liga pudiera tocar ese interruptor tendría las dos llaves y el veto no
  existiría.

  **Esto cierra la mitad del pendiente de la tarjeta del jugador.** La foto
  dejó de salir siempre: `GET /players/:id/card` la entrega solo si todos los
  rosters activos de esa persona la autorizan (`BOOL_AND`, no `BOOL_OR` — un
  veto que se puede saltar entrando por otra rama no es un veto). Se aplica en
  la **respuesta** y no al pintarla, que es lo que también la saca de la imagen
  que `playerShareCard.js` arma para redes: lo que el backend no manda no se
  puede compartir. Sin filas, `BOOL_AND` devuelve NULL, que no es `true`: falla
  cerrado. La trayectoria sigue saliendo y sigue pendiente — es otro cambio.

  **Lo que el plan decía y cómo quedó**, dos desvíos que vale anotar:

  1. El endpoint público iba a ser `/public/branches/…`. Quedó en
     `GET /leagues/branches/:branchId/teams/:teamId/roster`: esta app no tiene
     prefijo `/public` — su superficie pública son los endpoints de
     `routes/leagues.js` sin `authRequired`, y el vecino natural de este es
     `/branches/:branchId/standings`, que ya filtra por `l.is_public` igual.
  2. El roster público muestra quién está **hoy** (`end_date IS NULL`). La otra
     pregunta —quién estaba vigente **a la fecha del partido**— la necesita el
     pase de lista y llega con él.

  Responde **404 y no 403** a un roster privado, por la misma razón que la
  tarjeta del jugador: desde afuera no se debe poder distinguir "existe pero no
  te lo muestro" de "no existe". Un 403 confirmaría que esa categoría, ese
  equipo y esa rama existen.

  **La regla vive en un archivo puro**, `utils/rosterVisibility.js`, por la
  misma razón que el catálogo de roles: es la regla que decide si la cara de un
  menor sale en una página abierta, así que tiene que poder probarse sin
  Postgres — y eso es lo único que el CI alcanza. 10 pruebas nuevas (109 en el
  backend), y fijan las tres formas de romperla en silencio: que el default
  deje de estar apagado, que el equipo pueda subir el techo, y que NULL se
  confunda con FALSE.

  **Verificado contra la rama de Neon y en el navegador**, con un roster real
  de ONEFA sembrado a propósito con sus casos feos: nueve jugadores, uno **dado
  de baja a media temporada** (no sale), uno **sin número** (sale al final, con
  "—"), y los dos equipos del mismo partido en distinto estado — uno publicando
  fotos, el otro con el veto puesto.

  - El roster público del que veta **no trae la columna `photo_url` siquiera**,
    no es que llegue y no se pinte.
  - La tarjeta de un jugador del equipo que veta muestra iniciales; la del otro,
    su foto.
  - Prender el veto desde la pantalla del equipo apaga la foto en las **dos**
    superficies públicas al instante; apagarlo devuelve a NULL —"sigue a la
    categoría"— y no a `true`.
  - Editar el nombre de una categoría **no** le apaga el roster: los dos
    interruptores viajan juntos, mismo criterio que `auto_status_enabled` y sus
    horas en ese mismo handler.
  - La guarda contestó 403 al equipo ajeno, 400 a un valor que no es booleano
    ni null, y 401 sin sesión.
  - La consulta de la tarjeta se corrió contra los datos reales **dentro de una
    transacción con `ROLLBACK`** y `lock_timeout`, metiéndole al jugador una
    segunda membresía en el roster que veta: la foto se apagó, y después del
    ROLLBACK no se movió ni una fila.

- **Cada rol ya se nota en pantalla (2026-09-20)**: es el paso 5, el último de
  "Roles y fronteras de información", y con él el modelo completo corre de
  punta a punta. Se invita eligiendo rol, la lista de accesos dice con qué
  entró cada quien, y el panel esconde lo que ese rol no puede hacer.

  **El frontend no tiene la tabla de permisos, y ese es el punto.** `/auth/me`
  manda por cada liga y equipo `my_role`, `my_role_label` y `my_permissions`
  ya resueltos, y el frontend solo pregunta `puede(entidad, 'cuotas_club')`
  desde `utils/permisos.js`. La tabla vive en un solo lado (regla 6): un rol
  nuevo en el catálogo no obliga a tocar el frontend, y dos listas que podrían
  separarse simplemente no existen. Las etiquetas viajan resueltas por lo
  mismo — `treasurer` se lee "Tesorero de liga" en una liga y "Tesorero" en un
  equipo, y `editor` nunca se lee "editor" a secas.

  **Esconder no es proteger**, y está escrito en `utils/permisos.js` para que
  no se confunda después: quien decide es la guarda del backend, que vuelve a
  preguntar en cada petición. Un permiso de más enseña un botón que dará 403;
  uno de menos esconde algo que sí se podía. Ninguno de los dos abre nada, y
  `puede()` falla cerrado.

  **Se esconden acciones, no información.** Un coach conserva su pestaña de
  Perfil —la ve, no la edita— y su Resumen dice qué es lo suyo en vez de
  quedarse vacío: ese rol existe para mirar el equipo, así que esconderle el
  equipo lo dejaba sin nada. El editor de roster entra a la misma pestaña que
  el tesorero y ve **solo** los rosters de torneo; ni siquiera se le pide el
  padrón del club al backend, porque pedirlo sería pintar un 403 en rojo por
  algo que no es un error.

  **Dos defectos que este paso destapó**, los dos porque el selector hace
  posible por primera vez que haya más de un dueño:

  1. `POST /organizations/:id/transfer-owner` degradaba a **todos** los dueños
     para promover a uno — con dos dueños, ceder el puesto los tumbaba a los
     dos. Ahora solo se mueve quien cede, y ceder lo decide quien tiene el
     permiso `duenos`, no "el owner que la consulta devuelva primero".
  2. El botón "Quitar rep." de la liga pasó a contestar 409 siempre, desde que
     entregar es de una sola vía. Se reemplazó por lo que sí se puede:
     **entregar** mientras nadie lo haya reclamado, y **cancelar esa entrega**.
     Un equipo ya entregado se lee "👤 se administra solo" y no ofrece ninguna
     acción sobre su acceso.

  **Verificado en el navegador**, con los seis roles repartidos contra la rama
  de Neon: el coach ve Resumen y Perfil (sin botón de editar) y cero errores en
  consola; el editor de roster ve sus rosters de torneo y no el padrón; el
  tesorero del club ve los dos libros pero no "Administradores"; el visor de
  liga solo conserva "Ver mi página"; y a un administrador de liga el rol
  "Dueño" le aparece deshabilitado con su porqué. También se revisó el link de
  invitación **sin sesión** —dice "Te invitaron a … como Tesorero de liga"
  antes de pedir cuenta— y que el 409 de una entrega repetida se lea como
  explicación y no como error rojo.

  **Lo que no se construyó, a propósito**: el visor sigue entrando al panel de
  la liga con casi todo apagado. Su trabajo real el día del partido —pasar
  lista, capturar anotaciones, la hoja de visoría que firman los coaches y el
  árbitro— no está diseñado, y hacerle una pantalla antes de eso es hacer algo
  que habría que arrancar. Queda anotado en "Pendientes abiertos".

- **Administrarse solo y participar en una liga dejaron de ser la misma cosa
  (2026-09-20)**: es la corrección de fondo del modelo de roles, y la que hizo
  que las demás piezas cuadraran. Una liga se registra, **crea sus equipos para
  poder subir el calendario**, y después le entrega ese perfil a cada equipo.
  Al entregarlo **se sale de la administración de ese equipo**. Lo que no
  cambia es que el equipo sigue jugando su torneo: eso vive en `branch_teams` y
  no lo toca nadie al entregar.

  **"Revocado" era un mal nombre y una función equivocada, y ya no existe.** Era
  un solo botón contestando dos preguntas distintas —*¿el equipo se administra
  solo?* y *¿el equipo participa en esta liga?*— y por eso el ciclo de vida se
  contradecía a sí mismo: pedía que la liga no pudiera invitar a un equipo
  entregado *y* que pudiera volver a entregar uno revocado. Las dos no podían
  ser ciertas, y en esa grieta vivía la puerta trasera del modelo: revocar al
  representante, generar una invitación nueva, reclamarla uno mismo, y el padrón
  del club —CURP y fecha de nacimiento de menores, y el `share_token` que **es**
  la credencial del estado de cuenta de cada familia— quedaba del lado de la
  liga. No se arregló la contradicción: se quitó el concepto que la producía.

  Ahora la entrega es **de una sola vía**. `POST /invites/teams/:teamId` responde
  409 en cuanto el equipo tiene a alguien adentro, y lo que era "quitar
  representante" quedó reducido a cancelar un link que **todavía nadie reclamó**
  —una necesidad real, y que no le quita el acceso a nadie porque nadie lo
  tiene—. La pregunta "¿ya se administra solo?" se hace en un solo lugar
  (`orgTieneMiembros()`), porque dos redacciones de la misma pregunta abren
  justo el estado por el que se colaba esto.

  Lo que **queda abierto** y es cambio de modelo de datos: `teams.league_id`
  todavía significa dos cosas —"esta liga lo administra" y "sale en la lista de
  esta liga"—, así que una liga que ya entregó un equipo sigue editando su
  perfil y su roster. Lo que perdió es el padrón, las cuotas y el poder de
  repartir su acceso. El README tiene la sección con lo que falta y con lo que
  hay que decidir antes de escribirlo; el terreno está limpio (**0 equipos en
  más de una liga, 0 contradicciones** entre `league_id` y las inscripciones).

- **Los seis roles por fin hacen cosas distintas (2026-09-20)**: es el paso 3, y
  resultó más ancho que lo planeado. El plan decía "`allowedRoles` en
  `billing.js` y `playerBilling.js`", pero al construir el paso 4 primero salió
  que el agujero no estaba ahí: **`isOrgMember()` tenía `'editor'` en su lista
  por defecto**, así que un visor —que solo debe tocar marcadores— pasaba
  *todas* las guardas de `ownership.js`, los dos libros incluidos. Era inofensivo
  mientras no existiera forma de crear un `editor`, y dejó de serlo el día que la
  invitación empezó a llevar rol.

  El default bajó a `['owner', 'admin']` —el suelo— y las guardas se volvieron
  **fábricas por permiso**: una ruta ya no dice "aquí entran owner y admin", dice
  qué dominio toca (`guardaDeLiga('cobranza_liga')`, `guardaDePartido('marcadores')`,
  `guardaDeEquipo('estructura', 'ver')`) y el catálogo contesta quiénes son esos.
  Un partido pasó a guardarse con **dos** permisos distintos —`marcadores` para
  editarlo, `partidos` para borrarlo—, que es la única forma de que el visor
  exista sin poder desaparecer un resultado que no le gustó.

  **No movió el acceso de nadie**: al 2026-09-20 no había una sola fila con rol
  distinto de `owner` o `admin`, y esos dos tienen todos los permisos salvo
  `duenos`. Lo que cambió es a quién MÁS deja entrar cada ruta.

- **La invitación ya dice a qué invita, y entregar un equipo por fin lo entrega
  (2026-09-20)**: es el paso 4. Antes una invitación no llevaba rol —todo
  invitado entraba como `admin`, que puede absolutamente todo— y reclamar un
  equipo solo llenaba `teams.owner_user_id` sin dar de alta a nadie en la
  organización del equipo, que quedaba existiendo y vacía. Ahora `invites.role`
  viaja con el link, el claim lo escribe, y reclamar un equipo da de alta al
  representante como `owner` de su organización. Con eso se retiró el respaldo
  por `owner_user_id` de `teamClubRequired`, que es hoy la única guarda de
  `ownership.js` sin respaldo — a propósito: ahí un segundo camino no sería una
  red de seguridad, sería una segunda puerta al padrón.

  El rol se valida contra el **tipo** de organización y no contra el `CHECK`,
  que es la validación que el esquema no puede hacer: el `CHECK` acepta la unión
  de los seis porque el tipo vive en otra tabla, así que "un coach en una liga" o
  "un visor en un equipo" solo se pueden rechazar al invitar. Y nombrar a otro
  **dueño** exige el permiso `duenos`: un administrador que pudiera hacerlo se
  ascendería solo, y después podría quitar a quien lo invitó.

  `invites.role` nace NULL y lo ya generado se queda NULL, así que **no hay
  ventana de incompatibilidad al desplegar** ni backfill que correr: una
  invitación vieja entrega lo que entregaba. Esa regla vive en
  `utils/orgRoles.js` y no en la ruta, por lo mismo que el catálogo: un link
  repartido por WhatsApp hace tres días no se puede volver a probar a mano, y
  solo lo puro entra al CI. De paso, **"una invitación vigente a la vez" se
  volvió un error** en cuanto hubo roles —generar el link del tesorero mataba en
  silencio el del coach que se había mandado diez minutos antes— y ahora es una
  vigente **por rol**.

  **Verificado** (los tres cambios de arriba van juntos y se probaron juntos):
  5 pruebas unitarias nuevas (91 → 96); 22 comprobaciones de SQL contra la base
  real dentro de una transacción con `ROLLBACK`; las dos suites de cobranza en
  40/0 y 21/0, idénticas a las del paso 2; y una suite e2e nueva
  —`tests/invites-roles.e2e.mjs`, **59 comprobaciones**— porque ninguna de las
  dos de cobranza toca esto: las dos usan un equipo independiente cuyo dueño es
  el propio actor, así que nunca hay una liga entregando nada.

- **El link del estado de cuenta ya se puede copiar y revocar desde la app
  (2026-09-19)**: el endpoint (`POST /teams/:id/members/:memberId/rotate-token`)
  y el método del cliente (`api.rotateMemberShareToken`) existían desde hacía
  tiempo, pero **ningún componente los llamaba**: un `share_token` filtrado —se
  pegó en el grupo equivocado, la familia lo reenvió— solo se podía revocar
  entrando a la base. Junto con eso, "Copiar link" únicamente aparecía en la
  fila de quien **no** tenía teléfono, porque ahí ocupaba el lugar de
  "Recordar": un club que sí capturó los teléfonos no tenía forma de copiarlo
  nunca.

  Los dos viven ahora en la **ficha** del miembro, no en la fila. La fila no
  era el lugar: `.col-actions` va en `white-space: nowrap`, así que cada botón
  que se le agrega la ensancha —y el scroll horizontal de esa tabla ya es un
  pendiente abierto—. Copiar es ocasional y regenerar es raro y destructivo;
  ninguno de los dos amerita estar permanentemente en pantalla.

  Regenerar pide confirmación con el mismo `ConfirmDialog` que cancelar un
  movimiento, y el aviso dice lo que de verdad importa: **quien tenga el link
  viejo, incluida la familia, pierde el acceso**, así que después hay que
  mandarle el nuevo. No lleva casilla de "entiendo": el `checkboxLabel` de ese
  diálogo **no** es un acuse —es un selector de variante y no bloquea el
  confirmar—, así que usarlo aquí habría sido una casilla que no hace nada.

  **Verificado en el navegador**, con un equipo y un miembro **sintéticos**
  creados en la rama `desarrollo-local` (nombres y teléfono inventados). La
  fila reprodujo primero el problema tal cual: con teléfono capturado salían
  *Recordar · Ficha · + Pago · Movimientos* y **ningún** "Copiar link". Ya en
  la ficha, la sección nueva se ve bien y el diálogo de confirmación aparece
  **en lugar** de la ficha, no encima — que es la razón de cerrar el modal al
  abrirlo.

  La rotación se comprobó de punta a punta y no solo de vista: el
  `share_token` cambió, el link **viejo** pasó a responder **404** y el nuevo
  **200**. Y al mandar el recordatorio después, el mensaje de WhatsApp ya
  llevaba el token nuevo, así que el refresco posterior a rotar sí propaga.

- **El botón "Recordar" ya abre WhatsApp de verdad (2026-09-19)**: en
  `TeamFinancesSection.jsx` había dos `await` antes del `window.open`, y los
  navegadores solo dejan abrir una pestaña si la llamada cuelga **síncronamente**
  del clic. Safari la bloquea siempre y Firefox casi siempre, y la falla que eso
  producía era de las malas: la petición que marca `last_reminded_at` **sí**
  corría, así que la tabla decía "recordado hoy" y el mensaje nunca salía. El
  tesorero se queda tranquilo, la familia nunca se entera, y no hay forma de
  notarlo. Peor que si el botón no hubiera hecho nada.

  El orden estaba al revés **a propósito**, y el comentario lo decía: si se
  marca después, abrir WhatsApp cambia de pestaña —en celular, de app— y la
  petición se puede quedar a medias. El miedo era correcto; lo que no era
  correcto es que hubiera que elegir. Ahora el `window.open` va primero y
  síncrono (se puede, porque `whatsappReminderUrl()` es pura: arma el texto con
  lo que ya está en memoria y no consulta nada), y el registro va después con
  `keepalive`, que existe exactamente para las peticiones que tienen que
  sobrevivir a ese cambio. `request()` de `api/client.js` acepta ahora esa
  opción, y `markMemberReminded()` va aparte de `updateTeamMember()` para no
  cambiarle la firma a los otros dos lugares que la usan.

  **Verificado en el navegador, y vale la pena decir hasta dónde.** Lo que se
  midió es `navigator.userActivation.isActive` en el instante del
  `window.open`, que es la condición que los bloqueadores revisan: con una
  petición lenta (6 s, como la de un tesorero con datos móviles) el patrón
  viejo llega con `false` —la activación por gesto **expiró** durante el
  `await`— y el nuevo llega con `true`. Lo que **no** se pudo reproducir aquí
  es el bloqueo en sí: el único motor instalado es Chromium, que es el
  permisivo de esta historia, y además Playwright lo corre con el bloqueador de
  pop-ups desactivado. O sea, ahí se verificó la **causa** y no el síntoma.

  **El botón real sí se probó** (2026-09-19, más tarde): con un equipo y un
  miembro **sintéticos** —nombres y teléfono inventados— creados en la rama
  `desarrollo-local`, porque para entonces el padrón no tenía datos de nadie.
  El clic abrió WhatsApp en pestaña nueva con el mensaje y el link ya escritos,
  y `last_reminded_at` quedó grabado en la misma corrida: las dos mitades que
  antes se excluían ahora ocurren juntas, que era exactamente el punto.

- **El roster también se fecha en México, no en UTC (2026-09-19)**: la cobranza
  ya había cerrado este desfase; al roster le faltaban tres lugares. Los dos
  `UPDATE` que cierran una membresía en `routes/players.js` (mover a un jugador
  de equipo, y darlo de baja) usaban `CURRENT_DATE`, y la columna
  `player_team_memberships.start_date` tenía `DEFAULT CURRENT_DATE`. Con Neon
  corriendo en UTC, eso significa que **un alta o una baja capturada después de
  las 18:00 hora de México quedaba fechada al día siguiente**. No es dinero,
  pero es la trayectoria del jugador — y el día se cortaba mal igual.

  Los tres pasan a `HOY_MX` (`utils/sqlDates.js`), la misma expresión que ya
  usan los dos libros y el candado diario del cron. El `DEFAULT` se cambia con
  un `ALTER` nuevo al final de `db.js`, sin tocar el `CREATE TABLE` (regla 8), y
  las filas ya escritas se quedan como están: una fecha mal cortada del pasado
  no se distingue de una buena, y aquí se resuelve al leer, no se migra.

  `routes/admin.js` se queda con `CURRENT_DATE` a propósito: es una ventana de
  analítica de 30 días donde seis horas no cambian nada.

  **Verificado contra una rama de Neon** (copia de producción, creada y borrada
  para esto), todo dentro de transacciones con `lock_timeout` que terminan en
  `ROLLBACK`. Hoy la fecha UTC y la de México coinciden, así que una inserción
  normal no distingue una expresión de la otra y no habría probado nada: la
  prueba que sí prueba pone la **sesión de Postgres en UTC+14**, que reproduce
  exactamente la condición del bug — el servidor cree que ya es otro día. Ahí
  `CURRENT_DATE` daba `2026-09-20` y tanto el alta como la baja siguieron dando
  `2026-09-19`. Se comprobó además que ninguna otra fila se movió.

- **No poder escribir en producción desde local dejó de ser un párrafo y pasó a
  ser un candado (2026-09-19)**: la regla 1 de `CLAUDE.md` decía "nunca probar
  contra producción", pero nada lo impedía — la `DATABASE_URL` local apunta a la
  base real, así que cualquier clic en `localhost:5173` escribía filas de
  verdad. Ahora `npm run dev` **se niega a arrancar** en ese caso, con un
  mensaje que dice cómo crear la rama de Neon.

  Tres decisiones que no son obvias:

  1. **Solo actúa con evidencia POSITIVA de arranque local** —
     `npm_lifecycle_event === 'dev'` o `NODE_ENV=development` puesta a mano—,
     nunca por *ausencia* de `NODE_ENV`. Render corre `npm start` y en el
     repositorio no hay `render.yaml` que garantice que define `NODE_ENV`: un
     candado que se disparara "cuando no dice production" tumbaría la API de
     verdad el día que Render cambiara ese default. El costo de equivocarse no
     es simétrico.
  2. **La señal es de npm, no de node.** La lectura obvia era
     `process.execArgv.includes('--watch')`, y está **mal**: el modo watch de
     Node relanza el programa en un proceso hijo, y el hijo ve `execArgv`
     **vacío**. Se probó antes de escribirlo, no se supuso.
  3. **El host de producción no va en el código**, porque el repositorio es
     público: sale de `PROD_DATABASE_HOST`, que vive en el `.env` (que sí está
     en `.gitignore`). Sin esa variable el candado no puede actuar, y entonces
     lo **avisa en voz alta** en cada arranque en vez de callarse.

  La salida de emergencia es `ALLOW_PROD_DB` con la **fecha de hoy**
  (`$env:ALLOW_PROD_DB="2026-09-19"; npm run dev`), no un `1`. Un `1` olvidado
  en el `.env` deja el candado muerto para siempre sin que nadie se entere; una
  fecha deja de servir sola al día siguiente. Mismo criterio que el resto del
  proyecto: que la garantía sea un dato, no la memoria de alguien.

  De paso cierra el otro accidente de la regla 2 —levantar un segundo backend
  en el 4000 contra producción, que tumba las consultas del que sí está
  sirviendo—: el segundo ahora muere antes de correr `initSchema()`.

  **Lo que NO cubre, dicho de frente**: `npm start` en local y los scripts de
  `backend/scripts/` (que usan `pg` directo por la regla 3 y simulan por
  default). Cubre el accidente real, que es `npm run dev`.

  **Verificado** en los ocho escenarios, cada uno en su propio proceso porque el
  pool se memoiza: Render con `npm start` y sin `NODE_ENV` (no bloquea, que es
  el caso que no se podía romper), `npm run dev` contra producción (bloquea),
  con permiso de hoy (pasa), con permiso de ayer (bloquea), contra una rama de
  Neon (pasa) y sin `PROD_DATABASE_HOST` (avisa y pasa). Y de punta a punta: un
  `npm run dev` real se negó a arrancar sin abrir el pool. Los escenarios usan
  un host de producción **inventado**, para que un candado roto no tocara la
  base real ni en la prueba.

  **Y lo cubre el CI**, que es lo que hace que siga siendo cierto dentro de seis
  meses: la *decisión* se extrajo a `utils/prodGuard.js` como función pura —que
  es lo único que este proyecto puede probar sin Postgres— y `db.js` se quedó
  solo con el efecto. Son 13 pruebas nuevas (67 en el backend, 148 en total), y
  la que más importa es la que fija que **Render no se bloquea**: si alguien
  "mejora" el candado para disparar por ausencia de `NODE_ENV`, se pone roja en
  el CI en vez de caerse la API.

- **El cron dejó de ser una caja negra: vive en el repo y se ve en el panel
  (2026-09-19)**: era el pendiente más viejo de esta lista — `POST
  /api/notifications/trigger` lo llamaba un servicio externo cuya frecuencia no
  estaba escrita en ningún archivo, y la única forma de saber si seguía vivo era
  entrar al panel de un proveedor que nadie recordaba cuál era. Se atacó por los
  dos lados.

  **Se ve desde adentro.** La app registra ahora **cada** llamada: una fila por
  día en `cron_runs` con un contador (`calls`, `last_call_at`), no una fila por
  llamada — con el cron cada 15 minutos serían ~35 mil filas al año para
  responder lo mismo. Con eso, `GET /api/admin/cron` y una pestaña nueva **Cron**
  en el panel de administración contestan las dos preguntas: *¿sigue vivo?* y
  *¿cada cuánto corre?*

  La cadencia **no se configura, se mide**: 96 llamadas en un día completo son
  15 minutos entre una y otra. Por eso el umbral de "atrasado" tampoco es un
  número fijo — sale del ritmo observado (`max(2 × cadencia, 90 min)`), con un
  techo duro de 36 h para "sin señal". Así el panel sirve igual si el cron corre
  cada 15 minutos que si corre una vez al día, que era justo el dato que no se
  tenía. La bitácora se poda a 120 días desde el bloque diario.

  **Y deja de depender de un panel ajeno.** `.github/workflows/cron.yml` llama al
  endpoint cada 15 minutos, con `workflow_dispatch` (y un input `force`) para
  dispararlo a mano. Falla ruidosamente si el backend no responde, si el HTTP no
  es 200, o si `partidos_error` no es `null` — así GitHub manda correo en vez de
  que el fallo se quede en un log que nadie abre. La excepción son sus dos
  secretos (`CRON_TARGET_URL` y `CRON_SECRET`, que **faltan por crear**): si no
  están, avisa y se sale sin error. `schedule` se activa solo en cuanto el
  archivo llega a la rama default, así que fallar ahí serían correos de GitHub
  cada 15 minutos hasta configurarlo; que no esté configurado se ve en la
  pestaña Cron, en rojo, que es donde tiene que verse.

  GitHub no garantiza puntualidad en `schedule`, y se aguanta porque ninguna de
  las dos mitades depende de ella (ver "Cadencia del cron").

  El cron viejo se puede dejar corriendo mientras tanto — llamar de más es
  inofensivo por diseño — y apagarlo cuando la pestaña muestre las llamadas del
  nuevo.

  De paso, el endpoint acepta el secreto en **dos formatos**: `x-cron-secret`,
  el de siempre, y `Authorization: Bearer`. Es el mismo secreto; varios
  schedulers mandan solo el segundo (Vercel Cron entre ellos), y aceptar los dos
  es lo que deja cambiar de proveedor sin tocar el backend. Se agregó también la
  guarda de que `CRON_SECRET` exista: sin ella, con la variable sin definir los
  dos lados eran `undefined` y cualquiera podía disparar el cron.

  Verificado contra una rama de Neon (`pruebas-cron-salud`, ya borrada) y en el
  navegador. El contador sube 1→2→3 en llamadas sucesivas; `Authorization:
  Bearer` entra y un secreto malo da 401, igual que sin header. Los cinco
  estados del panel, uno por uno: con cadencia de 15 min, 89 minutos de silencio
  son `ok`, 91 son `atrasado` y 37 h son `sin_señal`; con cadencia diaria, 20 h
  y 35 h siguen siendo `ok` y 37 h no; la bitácora vacía es `sin_señal`. El
  script del workflow corrido tal cual contra el backend local: 200, `?force=1`,
  y salida 1 con anotación `::error::` cuando el secreto es malo. La pestaña
  revisada en el navegador en sus dos estados (🟢 Corriendo y 🟡 Atrasado). Las
  dos suites e2e **21 ok / 0 fallas** y **40 ok / 0 fallas**; 54 unitarias del
  backend y 81 del frontend en verde.

  **Dos defectos que salieron al probar en el navegador y se arreglaron**:
  `HOY_MX` devuelve un `DATE` que `pg` convierte a `Date` de JS, así que
  `String(d).slice(0,10)` daba `"Sat Sep 19"` y nunca casaba con el
  `to_char(…, 'YYYY-MM-DD')` de la otra consulta — el panel decía "0 llamadas
  hoy" con cuatro llamadas registradas, y estimaba la cadencia con el día en
  curso. Y la última columna de la tabla usaba `--ws-ink-dim` sobre el verde de
  la cancha, el mismo problema de contraste que el README ya tiene anotado para
  el pie del estado de cuenta público.

- **El libro liga→equipo llevaba seis horas al día dando cargos por vencidos
  (2026-09-19)**: `utils/sqlDates.js` existe desde que se descubrió que
  `CURRENT_DATE` se evalúa en la zona del servidor y Neon corre en UTC, seis
  horas adelante. Pero esa corrección se aplicó **solo al libro
  equipo→jugadores**: el de liga→equipo se quedó con `CURRENT_DATE` en cuatro
  lugares, así que los dos libros no estaban de acuerdo en qué día era.

  Efecto concreto, medido contra la base: un cargo que vence el 19 se contaba
  como **vencido desde las 18:00 hora de México del día 19**. Seis horas
  diarias, todos los días, en las que el equipo veía "vencido" en su estado de
  cuenta el mismo día que le tocaba pagar — y, si la liga tenía los
  recordatorios encendidos, recibía el aviso 🔴 "Cargo vencido" esa misma tarde.

  Los cuatro lugares: las dos consultas de `utils/billingReminders.js`
  (por vencer y vencido) y los dos KPI de `overdue_charges` de
  `routes/billing.js` — el del panel de cobranza de la liga y el del estado de
  cuenta del equipo. Los cuatro pasaron a `HOY_MX`. **El frontend no se tocó
  porque no calcula nada**: pinta el `overdue_amount` que le manda el backend,
  así que el valor se cambió en el único lado que lo produce.

  Para que no se vuelva a separar, las dos expresiones de fecha
  (`DUE_SOON_WINDOW` y `OVERDUE_WINDOW`) subieron al principio de
  `billingReminders.js` y ahora **las comparten los dos libros**, en vez de
  tener una copia cada uno — que es exactamente cómo se separaron. Es el mismo
  argumento que ya justificaba `sqlDates.js`, aplicado un nivel más arriba.

  Verificado contra una rama de Neon (`pruebas-tz-cobranza`, ya borrada). Las
  dos expresiones evaluadas en instantes fijos delimitan la ventana del bug:
  coinciden a las 17:59 hora de México y discrepan de las 18:00 a las 23:59.
  Con tres cargos sembrados en la frontera (venció ayer / vence hoy / vence
  mañana), el KPI suma **solo el de ayer**, y una corrida real del cron
  clasifica `{dueSoon: 2, overdue: 1}` y escribe los tres avisos correctos en
  la bandeja del equipo. Las dos suites e2e: **21 ok / 0 fallas** y **40 ok / 0
  fallas**. 54 pruebas unitarias en verde.

  **Queda fuera, a propósito**: `routes/players.js` cierra una membresía con
  `end_date = CURRENT_DATE` (dos lugares) y `player_team_memberships.start_date`
  tiene `DEFAULT CURRENT_DATE`. Es el mismo desfase, pero en el roster y no en
  el dinero: una baja registrada a las 7 pm queda fechada mañana. Anotado en
  "Pendientes abiertos".

- **El cron dejó de mezclar dos cadencias incompatibles (2026-09-19)**: `POST
  /api/notifications/trigger` hacía en la misma corrida dos trabajos que piden
  ritmos opuestos. Los avisos de partido leen una ventana de una hora
  (`match_date BETWEEN NOW() - 3h AND NOW() + 1h`), así que con un cron diario
  casi ningún partido cae dentro y el aviso **no se manda nunca**. La cobranza y
  la generación de mensualidades, al revés, con una corrida al día sobran: más
  que eso es barrer los dos libros completos decenas de veces sin nada nuevo que
  encontrar. Como el cron es externo al repositorio y **su frecuencia no se
  conoce** (sigue en "Pendientes abiertos"), una de las dos mitades llevaba
  tiempo mal servida y no había forma de saber cuál.

  Ahora el endpoint sigue siendo uno solo y sigue siendo seguro llamarlo con la
  frecuencia que sea: los avisos de partido corren en **cada** llamada y las tres
  fases de dinero corren **una vez al día**. La garantía es de la base y no del
  código, mismo criterio que `idx_club_ledger_auto_cycle`: la corrida diaria
  reclama el día insertando su fila en la tabla nueva `cron_runs`
  (`UNIQUE (phase, ran_on)` + `ON CONFLICT DO NOTHING`), y quien no gane la
  reclamación se salta esas fases. `ran_on` usa `HOY_MX` y no `CURRENT_DATE`,
  o el día se cortaría a las 18:00 hora local. Una corrida que reclamó y murió
  sin terminar (`finished_at IS NULL`, `started_at` de hace más de 15 min) la
  retoma la siguiente llamada, así que un reinicio a media corrida no bloquea el
  día hasta la medianoche. `?force=1`, detrás del mismo `CRON_SECRET`, vuelve a
  correr las fases diarias a mano.

  **Lo que de verdad estaba roto era otra cosa, y salió al separar**: la fase de
  partidos empezaba con `ensureVapid()`, que **lanza** si faltan las variables
  VAPID, y era la primera línea del handler. O sea que una configuración de push
  incompleta —o cualquier error en los avisos de partido— devolvía 500 y la
  cobranza y la generación de mensualidades **no corrían**, dos cosas que no
  tienen nada que ver con push. Comprobado contra la rama de Neon, no leyendo el
  código: con el código viejo y sin llaves VAPID, `POST /trigger` da **HTTP 500**
  y no factura nada; con el nuevo da 200, reporta `partidos_error` y la cobranza
  corre igual. La fase de partidos vive ahora en su propia función
  (`faseDePartidos()`) con su try/catch, y el error **sube a la respuesta** en
  vez de quedarse en un `console.error`: es el único rastro que este handler deja
  para un servicio de cron que no podemos inspeccionar. Por lo mismo, la
  respuesta ahora incluye los conteos de los dos libros de recordatorios, que
  antes se descartaban (`await runBillingReminders(db)` sin asignar).

  Esto **no** cierra el pendiente de la frecuencia del cron —sigue habiendo que
  entrar a ese panel— pero sí deja de ser la diferencia entre facturar y no
  facturar. La vía perezosa del panel sigue existiendo por la razón de siempre:
  el candado diario acota que el cron corra **de más**, no que se muera del todo.

  Verificado contra una rama de Neon (`pruebas-cron-cadencia`, ya borrada):
  primera llamada corre y la segunda se salta; `?force=1` vuelve a correr; **6
  llamadas en paralelo dejan exactamente una** con `corrio: true`; una corrida
  marcada como muerta hace 20 min se retoma y una de hace 2 min no; secreto
  equivocado sigue dando 401. Las dos suites e2e de cobranza después del cambio:
  **40 ok / 0 fallas** y **21 ok / 0 fallas**. 54 pruebas unitarias del backend
  en verde.

- **Los datos legales quedaron llenos y `/terminos` volvió a existir (2026-09-19)**: los
  cuatro campos de `frontend/src/config/legal.js` llevaban vacíos desde que se centralizaron el
  2026-09-16, y con `LEGAL_DATA_READY` en `false` la ruta `/terminos` no existía y su enlace no
  salía en el pie. Ya están llenos: **José Alfredo Reyes Silva** como persona física, domicilio en
  Cancún, Quintana Roo, `tacticalfootballmx@gmail.com` para derechos ARCO y Cancún, Quintana Roo
  como jurisdicción. **CFBAMX es nombre comercial, no una sociedad**, y no hizo falta constituir
  nada: el texto de las dos páginas ya estaba escrito para ese caso ("X, responsable de CFBAMX…").
  **El RFC no se publica en ningún lado** — `razonSocial` solo pide el nombre *tal como aparece*
  en el RFC, que es cosa distinta. De paso se corrigió un defecto que el campo vacío escondía: en
  `TermsOfService.jsx` la razón social salía pegada al paréntesis ("…Reyes Silva("nosotros")"),
  porque JSX se come el salto de línea entre `{expresión}` y el texto que sigue en vez de dejar un
  espacio; se arregló con un `{' '}` explícito. Verificado en el navegador, no solo leyendo el
  código: `/terminos` y `/privacidad` con los cuatro datos en su lugar y el pie mostrando los dos
  enlaces. 81/81 pruebas del frontend pasan.

- **Guardar un equipo respondía "Error interno del servidor" (2026-09-18)**: el
  formulario de equipo (logo, color, links predeterminados) fallaba con un 500
  en 91 de los 92 equipos, pero **el cambio sí se guardaba**. Los dos síntomas
  son la misma causa: `PUT /manage/teams/:id` escribe en dos pasos y no es
  atómico. Primero actualiza `teams` (por eso el logo quedaba guardado) y
  después toca `organizations`, donde viven país y descripción del equipo. El
  `<select>` de país manda `''` cuando no hay ninguno elegido, `toNull` solo
  traducía `undefined`, y `COALESCE('', country_id)` contra una columna
  `INTEGER` truena con `22P02 invalid input syntax for type integer: ""`. El
  equipo quedaba guardado y la persona veía un error.

  Con los links se veía peor que con el logo: lo último que corre en esa ruta
  es `syncTeamLinksToMatches()`, que copia los links predeterminados a los
  partidos sin jugar. Como el 500 pasaba antes, los links se guardaban en el
  equipo pero **nunca llegaban a los partidos** — el efecto visible de
  ponerlos.

  Se arregla en los dos lados, como pide la regla 6: un `toId()` junto a
  `toNull()` en `manage.js` y `leagues.js` (vacío = "no lo toques", igual que
  `undefined`), y los formularios mandan `country_id || null`, que ya era la
  convención de `RegisterLeague` y `RegisterOrganizationPage`. `TeamForm`
  además deja de mandar país y descripción cuando **no** es un equipo
  independiente: no los muestra, y mandarlos con el valor de arranque pisaba la
  descripción de la organización con `''`. `PUT /leagues/:id` tenía el mismo
  bug latente (hoy las 11 ligas tienen país, así que nadie lo había pegado) y
  de paso dejaba de guardar los estados de México cuando el país llegaba vacío.

  Verificado: las dos consultas contra producción dentro de una transacción con
  `ROLLBACK` (la vieja truena con 22P02, la nueva pasa) y el endpoint completo
  contra una rama de Neon — el payload del frontend viejo y el del nuevo
  responden 200, la descripción de la organización ya no se pisa y los links sí
  llegan a los partidos. Las 135 pruebas unitarias siguen pasando. **No** se
  revisó en el navegador: el cambio de UI es solo qué campos viaja el formulario.

  Queda abierto que la ruta no sea atómica: cualquier error después del primer
  `UPDATE` sigue dejando el equipo guardado y a la persona viendo un 500.

- **QA visual del cobro automático, la que faltaba (2026-09-18)**: se recorrió
  el panel en el navegador contra una rama de Neon, que era el último pendiente
  de la verificación. Lo que **sí** quedó bien: el bloque pasa de "Cobro
  automático apagado" a "activo" con su resumen correcto (`3 jugadores entran en
  el cobro` — excluyendo a la becada), el selector de fecha solo ofrece del 1 al
  28 igual que la restricción del backend, al activarlo se generaron los tres
  cargos al instante con su vencimiento, **a la becada no se le generó nada**, la
  pestaña ya dice "Padrón", y el estado de cuenta del papá muestra "Mensualidad
  de septiembre 2026 · SEP-2026" sin filtrar el teléfono del tutor. Los únicos
  errores de consola eran de Google Sign-In rechazando `localhost` como origen,
  que es artefacto de desarrollo local.

  Salieron **tres defectos que ninguna prueba automática podía ver**, porque las
  tres son texto o color:

  1. **La franja prometía cargos cinco días tarde.** Decía "próxima generación 18
     de octubre", pero ese valor es la **fecha de pago**: el cargo nace cinco
     días antes, el 13. La función que lo calculaba se llamaba
     `proximaGeneracion` y su propio comentario ya decía "la próxima fecha de
     pago" — el nombre y la etiqueta se habían separado del valor. Ahora dice
     "próximo pago" y la función se llama `proximaFechaDePago`.
  2. **El estado vacío seguía describiendo el botón que se eliminó.** Mandaba a
     un botón llamado "Generar cuotas" (no existe con ese nombre) y prometía que
     "a partir del mes que entra las vuelves a crear con un clic" — que es
     exactamente "Repetir el mes pasado", retirado ese mismo día. Ahora manda a
     prender el cobro automático y aclara que `Generar cargo` es para lo
     esporádico.
  3. **El pie del estado de cuenta no se ve** (1.16:1 de contraste). Queda
     abierto en el README: la solución es de diseño, no de copia.

- **La conexión a Postgres pedía no validar el certificado, y `pg` la estaba
  ignorando (2026-09-18)**: los once lugares que abren un pool —`config/db.js`,
  los ocho scripts de `scripts/` y las dos suites e2e— pasaban
  `ssl: { rejectUnauthorized: false }`. Ese parámetro **no tenía efecto**: `pg`
  hace `Object.assign({}, config, parse(connectionString))`, y como
  `DATABASE_URL` traía `?sslmode=require`, lo parseado devolvía `ssl = {}` y
  borraba el objeto de arriba. El resultado es que el código pedía *no* validar
  el certificado y `pg` validaba de todos modos, que es lo correcto pero por
  accidente. Se comprobó conectando a producción con `ssl: false`, que si el
  config explícito mandara significaría "sin TLS" y Neon rechazaría: conectó.

  Importaba arreglarlo por lo que venía después. `pg` 8.22 avisa en cada
  arranque que en la v9 los modos `require`, `prefer` y `verify-ca` adoptarán
  la semántica de libpq, donde `require` significa "cifra pero no valides". O
  sea: el día de un `npm update` la validación del certificado se habría
  apagado **sola**, sin que cambiara una línea del repo y sin ningún error. La
  cadena ahora dice `sslmode=verify-full` (hoy idéntico en comportamiento, pero
  explícito) y el objeto quedó en `rejectUnauthorized: true` en vez de borrarse:
  cuando la URL no trae `sslmode`, la clave `ssl` no aparece en lo parseado y
  entonces el objeto **sí** manda — borrarlo habría dejado ese caso conectando
  sin TLS. La variable `DATABASE_URL` de Render se cambió a mano el mismo día,
  así que el repo y el servicio quedaron consistentes.

  **Verificación**: el reporte de mensualidades corrió contra producción con la
  cadena nueva y el aviso de SSL desapareció; `npm test` dio 54/54; y las dos
  suites e2e corrieron contra una rama de Neon (`ssl-verify-full-test`) con
  **61 aserciones y 0 fallas**. La rama se borró al terminar.

- **La sección 10 del e2e de cuotas probaba al jugador equivocado (2026-09-18)**:
  la sección nueva de mensualidad automática afirmaba sobre Juan, que en la
  sección 3 ya había recibido una mensualidad **manual** con fecha escrita a
  mano (`2026-09-30`). Cuando el día de cobro calculado caía en ese mismo mes
  —o sea, casi todo septiembre— se disparaba la guarda blanda de
  `utils/monthlyCharges.js` ("el ciclo no cobra un mes que un humano ya cobró a
  mano"), no se generaba nada y las dos aserciones fallaban. **El motor estaba
  bien**: en la misma corrida, Guero sí recibió su cargo automático, y la única
  diferencia entre los dos es que su cargo manual estaba en `void`.

  Es decir, la suite era frágil por fecha: corriéndola el 29 de septiembre
  habría pasado sola. Ahora la sección crea sus propios miembros y calcula las
  fechas en vez de escribirlas, y se ganaron dos aserciones que no existían: que
  a quien ya le cobraron ese mes a mano **no** se le duplica, y que un cargo
  manual **cancelado** sí deja pasar al automático. De paso se arregló una
  aserción que no probaba nada —comparaba `0 === 0` sobre Juan, así que pasaba
  aunque la generación estuviera rota—. La suite pasó de 38 aserciones con 2
  fallas a **40 con 0**.

- **La mensualidad del club se cobra sola (2026-09-18)**: se retiró el botón
  "Repetir el mes pasado" (`POST /teams/:id/charges/repeat`,
  `RepeatPlayerChargeModal.jsx`) y en su lugar el club configura **una sola
  fecha** —el día en que se paga— y el cargo nace solo, cinco días antes, para
  cada miembro `activo` con cuota definida.

  No se quitó por sus bugs, aunque los tenía: **le volvía a cobrar a quien ya
  estaba dado de baja** (solo comprobaba que la fila siguiera existiendo en
  `club_members`, y una baja es justamente una fila que sigue existiendo) y
  repetía también los cargos que se habían cancelado en el lote original. Se
  quitó porque el modelo estaba mal de origen: si una cuota ya está configurada
  como mensual, que alguien tenga que acordarse de apretar un botón el día
  correcto de cada mes no es una función, es una tarea pendiente que la
  plataforma le deja al tesorero. El cargo esporádico —uniforme, viaje,
  arbitraje— se queda en **"Generar cargo"**, que ya no ofrece la categoría
  `mensualidad`.

  **La idempotencia es de la base, no del código**, porque la generación se
  dispara desde dos lados: el cron y la carga del panel. Lo segundo no es
  redundancia — el cron es **externo al repositorio** (no está en
  `.github/workflows/`, no hay `render.yaml`, no hay `node-cron`) y su
  frecuencia no está documentada en ningún archivo, así que si se cae el club
  dejaría de facturar en silencio. La garantía la da
  `idx_club_ledger_auto_cycle` sobre la columna nueva
  `club_ledger_entries.auto_cycle_key`, con `ON CONFLICT DO NOTHING`. Dos
  detalles del índice que no son detalle: su predicado es **inmutable** (no
  filtra por `status`), así que cancelar una mensualidad automática impide que
  se regenere; y la columna nace NULL en toda la tabla, así que el índice se
  crea sobre cero filas y **no puede fallar** por duplicados históricos — que
  importa porque `run()` de `initSchema()` se traga el error de una migración
  que falle. Por si acaso, el generador **se niega a insertar** si el índice no
  está, y `scripts/report-mensualidades-duplicadas.mjs` lo reporta.

  Detalle en el README, "Cuotas del club" → "La mensualidad se genera sola".

- **Cuatro correcciones del panel del club (2026-09-18)**, las tres primeras en
  producción:

  1. **El interruptor de recordatorios estaba muerto.** El frontend leía y
     escribía `member_billing_reminders_enabled` y el backend
     `player_billing_reminders_enabled`, así que la casilla siempre salía
     desmarcada y **cualquier clic la guardaba en `false`**
     (`Boolean(undefined)`): un club que los tuviera prendidos los perdía y no
     podía volver a prenderlos. Lo introdujo el renombre de la fase B (`dcf6ac7`)
     sobre una clave que el propio README marcaba como intocable — es la regla 6
     de CLAUDE.md rota: se cambió en un lado y en los otros dos no.
  2. **La situación se ignoraba al dar de alta.** `POST /teams/:id/members` no
     desestructuraba ni insertaba `status`, así que quien registrabas como
     **Becado** nacía **Activo** y al mes siguiente entraba en el cobro. Con la
     generación automática habría dejado de necesitar que alguien apretara un
     botón para cobrarle de más. La suite e2e creaba un becado y **nunca lo
     verificaba**; ahora sí.
  3. **La nota interna viajaba en el estado de cuenta público.**
     `GET /statement/:shareToken` devolvía `note` por movimiento. No se pintaba,
     pero estaba en el JSON y se leía con la pestaña de red — y el campo que la
     captura promete "solo la ves tú, no aparece en el estado de cuenta del papá".
  4. **`PATCH /teams/:id/settings` pisaba lo que no le mandabas.** Hacía
     `Boolean(req.body?.player_billing_reminders_enabled)` sin preguntar si la
     clave venía, así que en cuanto el panel mandó el interruptor del ciclo
     habría apagado los recordatorios en silencio. Ahora es parcial, como el
     `PATCH` de un miembro.

- **La fecha de hoy se calcula en México, no en UTC (2026-09-18)**: `CURRENT_DATE`
  se evalúa en la zona del servidor de Postgres y Neon corre en UTC, seis horas
  adelante. Consecuencia real: **un cargo que vencía hoy se marcaba vencido desde
  las 18:00 hora de México del mismo día**, y el papá que pagaba a las 7 pm veía
  "vencido" en su estado de cuenta. Se sacó a `utils/sqlDates.js` (`HOY_MX`), que
  pone la zona **en la expresión** y no en la sesión: con un pooler en modo
  transacción un `SET TIME ZONE` no es confiable, por el mismo motivo por el que
  `pg_advisory_lock()` se tuvo que cambiar por su versión de transacción. Se
  aplicó en `routes/playerBilling.js` y en `runPlayerBillingReminders`; el libro
  de la liga sigue con `CURRENT_DATE` (ver "Pendientes abiertos").

- **Un lote de cargos es atómico (2026-09-18)**: `POST /teams/:id/charges`
  insertaba fila por fila en un `for...await`. Si tronaba en el jugador 20 de 40
  quedaba **medio lote creado**, ya visible en los saldos de veinte familias, y no
  hay acción de "cancelar el lote": había que cancelar cargo por cargo, cada uno
  con su ajuste. Ahora es un solo `INSERT` multi-fila, que es una sola sentencia y
  por lo tanto atómica pase lo que pase con el pooler.

- **La pestaña "Jugadores" se llama "Padrón" (2026-09-18)**: el padrón del club no
  son solo jugadores — hay becados, gente que entrena sin estar en ninguna liga y,
  más adelante, staff. Es además la palabra que ya usaban el README, los
  comentarios del código y la propia pantalla. **La ruta sigue siendo
  `/panel/equipo/:id/jugadores`**: cambiarla rompería links guardados y abriría
  una ventana de incompatibilidad al desplegar, que es caro por una etiqueta.

  De paso, `recent_batches` dejó de contar los cargos **cancelados** (sumaba
  montos que ya no existían) y ahora distingue el lote del ciclo del capturado a
  mano (`is_auto`).
- **Las tarjetas que se abren sobre la cancha van en negro (2026-09-17)**: la
  tarjeta del partido en MatchPage y las fichas de equipo y de sede
  (`.team-profile-modal`, en modal o embebidas) pasaron del verde `--card` a un
  negro propio (`--card-open`). El verde sobre el fondo de cancha casi no se
  despegaba y el amarillo de los botones perdía fuerza; al abrir un partido, sus
  cuatro tarjetas —partido, local, visitante y sede— ahora se leen como una sola
  pantalla. **No cambian** las portadas sin imagen ni los logos sin imagen: ahí
  el degradado verde es el contenido, no el fondo. Tampoco cambian las tarjetas
  del calendario ni el grid de equipos/sedes, donde la tarjeta es un renglón de
  una lista y no la pantalla.

  La vista previa del editor (`.team-editor-preview`, en el formulario de equipo
  y de sede y en "Así se ve el perfil de tu equipo") va del mismo negro **a
  propósito**: promete "así se ve tu ficha", así que tiene que verse igual. Por
  lo mismo sus campos editables dejaron de ser verdes — públicamente ese valor
  es texto sobre negro, y lo que marca qué se puede escribir es el borde. Se
  salvan el selector de color del club (`type="color"`), donde el fondo es el
  dato, y todos los formularios fuera del preview, que siguen en verde.

  Dos detalles de cascada: la tarjeta de MatchPage heredaba el `:hover` verde de
  las del calendario aunque ahí es un `<div>` y no un `<Link>`, y el borde rojo
  de "en vivo" pesaba menos que el selector nuevo y se lo comía; los dos quedaron
  fijados explícitamente. El campo del hex del color del club, de paso, dejó de
  salir blanco del navegador: era el único campo del editor fuera de un
  `.field`, así que nunca heredó los estilos del formulario.

  **Verificación**: es un cambio de solo CSS, así que se probó con el
  `styles.css` real en el navegador sobre el marcado de MatchPage y del editor,
  **sin levantar el backend** para no tocar la base de producción. Comprobado por
  estilos calculados: las cuatro tarjetas en `rgb(16,18,17)`, el hover de la de
  MatchPage sin cambio de color, el borde rojo de "en vivo" intacto, la tarjeta
  del calendario todavía en verde `rgb(52,126,58)` y un `.field` fuera del
  preview también. 81 unitarias de frontend en verde. Falta verla contra datos
  reales al desplegar.

- **Fase B de la separación del padrón: un solo campo de nombre, y el padrón
  deja de llamarse "players" (2026-09-17)**: cierra lo que la fase A dejó a
  medias a propósito. El nombre de un miembro del club es ahora **un solo
  campo** (`display_name`) de punta a punta — el formulario pide "Nombre" y ya
  no exige apellido, así que un club puede registrar a "El Güero", o a "Chispa"
  a secas, que es lo que `players.last_name NOT NULL` hacía imposible. Se fue
  del backend la capa de compatibilidad (`nameCompatSql`, `splitDisplayName`,
  `memberAsPlayer`, y el `split_part` que partía el nombre por el primer
  espacio), y la superficie de la API pasó de `player`/`player_id` a
  `member`/`member_id`: `/teams/:id/players/:playerId/entries` →
  `/members/:memberId/entries`, `/accounts/:playerId` → `/members/:memberId`
  (editar y dar de baja quedaron en la misma URL, separadas por el método), y
  las claves `players`, `player_count`, `{ player, account }` y
  `{ player: {...} }` del estado de cuenta público. El detalle completo, con la
  tabla antes/ahora, está en "Cuotas del club → Fase B" del
  [README](../README.md).

  **Salieron dos bugs de la fase A que las suites no cubrían, los dos vivos en
  producción.** (1) El libro de un miembro hacía `SELECT ... FROM players` con
  un id de `club_members`: son padrones distintos y sus ids no se corresponden,
  así que el modal de movimientos salía con el nombre de **otra persona** o
  vacío. (2) **Repetir un lote de cargos estaba roto al 100%**: el código leía
  `r.player_id` de `club_ledger_entries`, cuya columna es `member_id`, así que
  el endpoint respondía *400 "Ningún jugador válido para repetir el cargo"*
  siempre, con lote válido y jugadores en plantel. El renombre arregló el
  segundo solo; el primero se corrigió apuntando la consulta a `club_members`.

  **Verificación**, en una rama de Neon (`fase-b-test`), nunca contra
  producción: las dos suites e2e antes y después — **46 y 0 de partida, 47 y 0
  al final** (la de más comprueba que un nombre de una sola palabra se guarda
  tal cual); 81 unitarias de frontend y 54 de backend; un **smoke test de
  contrato** de 18 comprobaciones que verifica que cada clave que lee el
  frontend existe en la respuesta — hizo falta porque el build de Vite compila
  igual un `data.players` que ya no existe, y cazó tres roturas del propio
  refactor; y **QA visual en el navegador** contra la rama: Resumen, Finanzas,
  Jugadores, el modal de movimientos, la ficha, el estado de cuenta público del
  papá, el alta de "Chispa" y repetir un lote. La rama se borró al terminar.

  **Ojo al desplegar**: es un cambio de contrato sin solapamiento, y el frontend
  (Vercel) y el backend (Render) no terminan de desplegarse al mismo tiempo, así
  que hay una ventana en la que un lado pide una ruta que el otro ya no sirve —
  y las pestañas ya abiertas siguen con el bundle viejo hasta recargar. Solo
  afecta a la cobranza del club, son 404 y no escrituras malas, y se arregla
  recargando. Las salidas están en "Fase B" del README.

  **Quedó fuera a propósito**: el prefijo `/api/player-billing` y el archivo
  `routes/playerBilling.js` (mueve los 18 endpoints del router de golpe en vez
  de los 5 de esta fase — misma clase de cambio, más grande),
  y `created_by_side = 'player'` más los tipos de notificación `player_*`, que
  son valores guardados y piden migración — vale la regla 6 de `CLAUDE.md`: los
  tres lados o ninguno, y se eligió ninguno. Está anotado en "Pendientes
  abiertos".
- **`CLAUDE.md`, el changelog aparte, y las funciones que nadie había
  documentado (2026-09-17)**: el README pasó de 1,629 líneas a un índice por
  dominio. Lo cronológico se movió a este archivo y las reglas de trabajo a
  [`CLAUDE.md`](../CLAUDE.md), que antes había que deducir leyendo todo. De paso
  se documentaron **siete módulos vivos en producción que no aparecían en el
  README** —941 líneas de backend—: predicciones y quinielas (la función con más
  uso real de la app, 36 participantes), transmisiones por medios, tiendas con
  bot de WhatsApp, "Mi cartelera" y el tracking de patrocinadores. Ninguno tenía
  sección propia; cuatro de ellos (`bot.js`, `broadcasts.js`, `pools.js`,
  `predictions.js`) no se mencionaban **ni una sola vez**.
- **Faltaba la tabla `bot_messages` (2026-09-17)**: `routes/bot.js` la lee y
  escribe en tres lugares y **nunca se creó en `db.js`** — no estaba en ninguna
  migración. No había reventado porque el bot todavía no está conectado (faltan
  el número de WhatsApp y la llave de Anthropic), así que ese código nunca se
  había ejecutado. El día que se conectara, el `SELECT` habría tronado con
  *relation "bot_messages" does not exist*; como el webhook no alcanza a
  responder 200, Meta habría reintentado el mismo mensaje en ciclo y el cliente
  nunca habría recibido respuesta — con 500 repetidos en Sentry sin relación
  obvia con la causa. Se agregó siguiendo el patrón de `notifications`, con
  `CHECK (role IN ('user','assistant'))` (los dos valores que acepta la API de
  Claude) y el índice `(organization_id, wa_from, created_at DESC)`, que es
  exactamente la consulta de los últimos 10 turnos. **Sin verificar contra un
  Postgres real**: no hay uno local y no se corrió contra producción. Ojo con
  esto al arrancar — `run()` en `db.js` se traga los errores de migración en
  silencio, así que si el SQL tuviera algo mal la tabla simplemente no existiría
  y nada lo diría en los logs.

- **El candado de migración se filtraba con el pooler de Neon (2026-09-16)**: `initSchema()` usaba `pg_advisory_lock()`, que vive en la **sesión**, y la app se conecta al endpoint **pooler** (PgBouncer en modo transacción), donde una "sesión" no es una conexión propia. Se encontró en la base una conexión **ociosa y atendiendo consultas normales con el candado puesto**: la siguiente migración se habría quedado esperando para siempre, colgando el arranque del servidor sin ningún error que lo explicara. Ahora es `pg_advisory_xact_lock()`, que se suelta solo al cerrar la transacción pase lo que pase, con un `SAVEPOINT` por migración para no perder la tolerancia a fallos de antes. Verificado contra la base: dos corridas seguidas, cero candados colgados, y el arranque sigue tardando lo mismo (9s). Ver "El candado de migración" en la sección de posiciones.

- **Tabla de posiciones y modelo de competencia (2026-09-16)**: la app ya sabía qué partidos se juegan, pero no **cómo se compite** — no había forma de decir que una liga corona campeón por conferencia y otra tiene un solo campeón general. Se agregaron tres piezas: **`phases`** (qué se está jugando, que es lo que permite que la tabla cuente la temporada regular y deje fuera playoffs y amistosos), **`titles`** (a qué nivel se corona campeón) y la configuración de la tabla por rama (niveles publicados + reglamento de desempates). Con `scope` + `decided_by` caben sin casos especiales la NFL (campeón de división, de conferencia y Super Bowl), ONEFA (dos campeones de conferencia y **ningún** campeón general — esa ausencia es justo cómo se representa que no hay juegos interconferencia) y LFA (un solo campeón). La jerarquía quedó alineada con el modelo estándar de la industria (Sportradar/SportMonks/IPTC SportsML), que ya era casi la que había. Ver la sección **"Tabla de posiciones y modelo de competencia"**.
  La fase y el campeón se resuelven **al leer**, no se migra nada: un partido sin `phase_id` deduce su fase de `week_label` como siempre, y el campeón sale de la tabla o del partido decisivo (`title_overrides` guarda solo la excepción). Los desempates son **configurables por rama** porque no existe un orden universal — **ni siquiera dentro de un mismo deporte**: ONEFA ordena por juegos ganados y la NFL por porcentaje, ambas de americano. Cada criterio es un par (métrica, universo), y lo que separa a un reglamento de otro es en qué posición va el "entre sí" y qué se hace cuando empatan tres o más. Por lo mismo, ni los sistemas de competencia ni los preconfigurados de desempate se nombran por un deporte: un sistema de competencia (todos contra todos, eliminación directa, sistema suizo) no le pertenece a ninguno.
  **Verificado contra la base real** con LFA 2025 y leyendo ONEFA 2026 (ver "Verificado contra la base real" en esa sección). De ahí salieron dos bugs que las pruebas unitarias no podían encontrar: el estado de un partido terminado es `'finished'`, no `'final'` —la tabla habría salido toda en ceros— y crear una fase no servía de nada si había que reasignarle los partidos a mano. También se unificó `utils/scoring.js`: los puntos de la quiniela ahora salen de la fase resuelta y no de la etiqueta de jornada, con el ranking del concurso en curso comprobado renglón por renglón (36 participantes, 433 puntos, cero diferencias).

- **La conferencia se dice una vez por equipo, no una vez por partido (2026-09-16)**: hasta ahora, al capturar cada juego había que elegirle rama, conferencia y grupo en el formulario. Eso era dato **derivado capturado como dato primario**: el hecho estable es "este equipo juega en esta conferencia", y a qué conferencia pertenece un partido es consecuencia de qué equipos lo juegan. En ONEFA eran ~130 selecciones de dropdown que no tenían por qué existir. Ahora la conferencia/grupo se registra en **`branch_teams`** (la tabla que ya decía qué equipos están inscritos en cada rama) y el partido la hereda. Queda separado por temporada **sin trabajo extra**: una rama cuelga de categoría → torneo, y el torneo tiene año, así que mover un equipo de conferencia el año que entra no reescribe a qué conferencia perteneció el pasado.
  La resolución vive en **un solo lugar**, `backend/src/utils/matchScope.js`, que exporta el fragmento de SQL que usan las tres consultas públicas más el árbol del panel. El orden es: override explícito del partido → la conferencia de los equipos → la del grupo asignado a mano → `matches.conference_id`. Ese último es lo que se capturó a mano antes de este cambio: **se conserva íntegro en la base** y pasa a ser el respaldo para el partido que no tenga de dónde derivar. Como la derivación resuelve **al leer** y no reescribe filas, un partido mal capturado se corrige solo.
  Tres decisiones que no son obvias y que conviene no revertir sin pensarlas. (1) **Se deriva solo cuando los DOS equipos tienen conferencia.** Con uno bastaría para que un amistoso contra un invitado de fuera (que no está en ninguna conferencia) se colara al calendario de la conferencia del rival como si fuera juego oficial — es exactamente el caso del scrimmage contra Whittier College, y por eso ese partido aparece sin conferencia, a propósito. (2) **Un partido entre conferencias distintas pertenece a las dos** (`conference_id` + `conference_id_2`) y sale al filtrar por cualquiera, mismo patrón que ya tenían los grupos con `group_id_2`; nadie lo marca a mano, se detecta solo. (3) El override por partido es **columna nueva** (`matches.conference_override_id`), no la vieja reutilizada, justo para no pisar el respaldo.
  En el panel, los equipos de cada rama ahora salen **agrupados bajo su conferencia**, con los que no tienen ninguna hasta abajo y visibles — son justo los que hay que asignar. El formulario de partido dejó de pedir la conferencia: la enseña ya heredada ("14 GRANDES — heredada de los equipos"), marca el cruce cuando lo hay, y si a algún equipo le falta el dato **lo nombra** en vez de adivinarle una conferencia. Cambiarla se hace en la rama, una vez, y todos sus partidos se reacomodan solos. En una rama sin conferencias (LFA, que juega todos contra todos) no aparece nada de esto.
  De paso se cerró una brecha real: **el importador de Excel no guardaba `home_team_id`/`away_team_id`**, solo el nombre en texto, así que todo calendario cargado por Excel —el camino por el que entran los calendarios grandes— habría quedado fuera de la derivación. Ahora sí las guarda.
  **La página del partido nunca había mostrado la conferencia**, ni antes ni después del cambio de modelo: no era que no llegara el dato, es que esa fila (`match-card-meta`) solo pintaba jornada, sede y temporada. Ya la muestra. La etiqueta la arma `matchScopeLabel()` en `frontend/src/utils/matchScope.js`, y la usan **las tres pantallas** —panel, calendario y página de partido—; antes el panel tenía su propia copia, y con dos copias tarde o temprano una dice "NACIONAL — NORTE" y la otra "NORTE" para el mismo partido.
  Para arrancar con lo que ya existe está **`backend/scripts/backfill-team-conferences.mjs`**: lee la conferencia que cada equipo ya tiene repetida en sus partidos, decide por mayoría (un partido suelto mal capturado no arrastra al equipo entero), reporta los empates en vez de inventarlos, y escribe **únicamente** en `branch_teams` — nunca en `matches`, `predictions` ni `pools`. Simula por defecto; escribe solo con `--apply`.
  **Estado real de los datos**: ONEFA ya quedó asignada a mano desde el panel, y de paso se aprovechó para partir `NACIONAL` en tres grupos (`BAJÍO`, `CENTRO`, `NORTE`) — 32 equipos con conferencia, 18 de ellos también con grupo, y **132 de 133 partidos derivan su conferencia de los equipos** (el 133 es el scrimmage). Los 9 inscritos sin conferencia son los 8 de LFA, que no usa conferencias, más el invitado. Verificado antes de aplicar nada: la migración, el relleno y las tres consultas públicas se corrieron contra los datos reales dentro de una transacción con `ROLLBACK`, con `lock_timeout`, para comprobar que el partido J3 marcado `NACIONAL` con los dos equipos de `14 GRANDES` se corregía solo, que los dos sin conferencia se llenaban, que LFA no se movía y que ni una fila de `matches` ni de `predictions` se tocaba.
- **Primeras pruebas automáticas que corren solas, y el CI ya las corre (2026-09-16)**: 93 pruebas unitarias con el runner que ya trae Node (`node --test`) — **sin Jest, Vitest ni ninguna dependencia nueva**. 30 en `backend/tests/unit/` y 63 en `frontend/tests/unit/`, con `npm test` en ambos lados y un paso nuevo en cada job del CI. Cubren lo que **se puede** probar sin base de datos ni navegador: la conversión de zonas horarias, los validadores de las dos puntas, el formato de dinero de cobranza, el cálculo del estado de un partido y el texto al compartir. Esto era la Fase 3 del roadmap de negocio, que estaba prácticamente en cero: las dos suites de punta a punta de cobranza son valiosas pero se corren **a mano** contra una rama de Neon, así que hasta hoy ningún cambio se verificaba solo. La elección de qué probar no fue al azar — se priorizó `utils/timezones.js` porque un error de zona horaria **no truena**: no hay excepción ni nada en Sentry, solo un partido anunciado a la hora equivocada. Tres cosas que las pruebas fijan y que no estaban escritas en ningún lado: que Tijuana **sí** tiene horario de verano mientras el resto de México **no** (coinciden en julio y no en diciembre), que `zonedTimeToUtcISO` resuelve hacia adelante una hora que no existe por el salto de horario, y que un marcador de **0-0** sí se anuncia al compartir (`0` es falsy y una revisión ingenua lo desaparecería). Hay una prueba que cruza las dos puntas a propósito: `frontend/tests/unit/matchDisplay.test.mjs` importa la lista de zonas del backend y verifica que toda zona que el backend acepta tenga etiqueta en el frontend — hoy están sincronizadas, y sin esa prueba separarlas no rompe nada, solo hace que el calendario muestre "America/Bogota" en crudo. `npm test` **no** corre las suites de cobranza: el patrón es `tests/unit/*.test.mjs`, así que nunca va a intentar hablarle a una base de datos por accidente.
- **Los datos legales viven en un solo archivo, y los Términos se ocultaron mientras tanto (2026-09-16)**: los placeholders (`[Razón social...]`, `[domicilio...]`, `[correo...]`, `[ciudad/estado]`) estaban escritos a mano dentro de `TermsOfService.jsx` y `PrivacyPolicy.jsx`, **visibles en producción** a cualquiera que abriera `/terminos`. Ahora los cuatro datos viven en `frontend/src/config/legal.js` y las páginas los leen de ahí. Mientras estén vacíos, `LEGAL_DATA_READY` es `false` y **los Términos de Servicio no se publican**: la ruta `/terminos` no existe (cae en "Página no encontrada") y el enlace desaparece del pie de página — unos Términos sin saber quién los emite ni ante qué tribunales se reclaman no obligan a nada. El **Aviso de Privacidad sí se queda publicado**, y es a propósito: el inicio de sesión con Google exige que ese link funcione, y un 404 ahí pone en riesgo el login de toda la app. Lo que hace mientras tanto es **omitir** las frases que dependen de los datos faltantes en vez de enseñar corchetes ("El responsable de CFBAMX… trata tus datos", sin `mailto:` vacío). Para publicar todo: llenar los cuatro campos de `legal.js` y ya — nada de rutas, pie de página ni variables de entorno en Vercel. Verificado en el navegador en los dos estados, vacío y lleno.

- **Pasada de limpieza de deuda técnica (2026-09-15)**: cuatro cosas chicas que estaban anotadas como pendientes y no dependían de nada externo. (1) **Pool de Postgres con valores explícitos** y, lo importante, el manejador `pool.on('error')` que faltaba — sin él un error en una conexión **ociosa** (exactamente lo que pasa cuando Neon se duerme y corta del otro lado) se emitía sin escucha y **tiraba el proceso entero de Node**; ver "Pendientes conocidos" en el README. (2) **Código muerto de vuelos borrado** de `matchServices.js` (`buildFlightSearchUrl`, `ORIGIN_CITY_OPTIONS`): nada los importaba desde que el widget embebido reemplazó el approach de link directo. (3) **Reindentado** del contenido dentro del `.dashboard-panel` de `LeagueStructurePanel.jsx` y `TournamentMatchesPanel.jsx` — cosmético del fuente, el render no cambió; **la QA visual de esas dos pantallas seguía pendiente** (se hizo el 2026-09-17 para `LeagueStructurePanel`; `TournamentMatchesPanel` sigue sin verificarse — ver "Pendientes abiertos" en el README). (4) **`backend/scripts/diagnose-failed-leagues.mjs`**, para el pendiente de las ligas que no se pudieron registrar: escrito, **sin correr todavía**. Se corrigieron además dos cosas del propio README que ya no eran ciertas: el bullet que decía que "Registrar Organización" solo ofrecía Liga (los cuatro tipos se registran desde hace tiempo, `routes/organizations.js`) y el que decía que el código muerto de vuelos se había dejado a propósito.
- **Badge "✓ Verificado" en la ficha pública del equipo**: antes solo se veía en el panel del propio equipo. Lo que faltaba era del lado del backend — `is_verified` vive en `organizations`, no en `teams`, y **ninguno** de los cuatro endpoints públicos que alimentan `TeamCard`/`TeamInfoPanel` lo traía: `/leagues/all-teams` (Home), `/leagues/:slug/teams` (página de liga), `/leagues/tournaments/:id/public` (torneo) y los `home_team_details`/`away_team_details` de `/leagues/matches/:id` (página de partido). A los cuatro se les agregó el `LEFT JOIN organizations` con el mismo patrón que ya usaban `manage.js` y `auth.js`. En el frontend: palomita sola en la tarjeta (es chica y va en cuadrícula, con el texto en `title`/`aria-label`) y la pastilla completa `.pill is-ok` en la ficha, la misma que ya usaba `TeamWorkspace`. Si el equipo no está verificado no se dice nada — a diferencia de la página pública de liga, aquí no hay un "espacio no administrado oficialmente" que aclarar.
- **El CI ya cubre `scripts/` y `tests/`, y los `.mjs`**: el paso de sintaxis del backend corría `find src -name "*.js"`, así que los dos recorridos de punta a punta y los scripts de diagnóstico (todos `.mjs`) quedaban fuera del chequeo. Ahora son 38 archivos en vez de 36. Sigue sin *correr* los tests — eso necesita un backend vivo y una rama de Neon.
- **Cerrada una fuga de datos en la tarjeta pública de jugador, y arrancada la separación de las dos poblaciones.** `GET /api/players/:id/card` es público y hacía `SELECT * FROM players` sin exigir nada más: servía **cualquier** fila de `players`, incluidos los clientes del padrón de un club —nombre, fecha de nacimiento, CURP y foto, en buena parte menores de edad— a cualquiera que adivinara un id. Ahora exige **al menos una membresía de torneo** (un cliente del padrón responde 404, no 403: desde afuera no se debe distinguir "existe pero no te lo muestro" de "no existe") y devuelve solo los cinco campos que la tarjeta pinta — el CURP es identificación oficial y tampoco tenía por qué salir para los jugadores reales. La causa de raíz era compartir tabla, y de ahí sale el cambio de fondo: **`club_members` + `club_ledger_entries`** (ver "Dos poblaciones distintas" del README). El esquema ya está; **el código de cobranza todavía no se ha movido a las tablas nuevas.**
- **Dos poblaciones distintas: el cliente del club dejó de ser un `players` (fase A).** Antes, dar de alta a alguien en el padrón de cobranza creaba una fila en `players`, la misma tabla del roster de torneo. En cuanto a filas ya eran independientes (importar del roster copiaba, no enlazaba), pero compartir tabla traía tres problemas reales: nada distinguía a un cliente de un atleta, la tarjeta pública servía **cualquier** fila de `players` (ver la fuga de arriba), y `first_name`/`last_name NOT NULL` obligaba al club a inventarle un apellido a quien solo conoce por su apodo. Ahora el padrón vive en **`club_members`** —con **un solo `display_name`**, así que "El Güero" es un nombre válido— y su libro en **`club_ledger_entries`**, colgado del miembro y no del jugador. `players` se queda para lo único que es: quién puede jugar en qué rama de qué torneo.
  Se hizo en dos fases a propósito. Esta, la A, **cambia dónde viven los datos sin tocar el contrato de la API**: sigue respondiendo `player_id`, `first_name` y `last_name` (derivados del `display_name`), así que el frontend no se movió ni una línea. Eso permitió usar las suites de punta a punta como juez: **46 aserciones, 0 fallas antes y 46, 0 después**, con el único cambio en las pruebas siendo una consulta que lee la tabla directo. Si se hubieran renombrado las URLs al mismo tiempo, habría habido que editar las pruebas, y una prueba editada ya no demuestra que nada se rompió. La fase B —renombrar la superficie y poner un solo campo de nombre en el formulario— queda pendiente y no toca saldos.
  Efecto colateral bueno: el borrado de un jugador del roster (`DELETE .../roster/:playerId?hard=true`) ya **no** tiene que revisar si esa persona tiene cuenta en algún padrón o movimientos de cuotas. No puede tenerlos. Esa comprobación existía solo porque las dos poblaciones compartían tabla.
  **Las tablas viejas ya no se crean.** Sus `CREATE TABLE` se quitaron de `db.js`: mientras estuvieran, cada arranque del servidor las volvía a crear vacías después de borrarlas y nunca se acababa de limpiar. Una base nueva ya no las tiene. En una que ya existía siguen ahí con sus datos hasta que se corra `scripts/cleanup-legacy-club-padron.mjs`, que **simula por defecto**, enseña fila por fila con el dueño de cada equipo, y solo dropea con `--confirm` — una tabla de dinero no se borra como efecto secundario de reiniciar un servidor. Probado en la rama: dropeadas, servidor reiniciado, **no se recrearon**, y las 46 aserciones siguieron pasando.
- **Quitar un jugador del roster, y rechazar una solicitud de publicación**: los dos huecos que quedaban pendientes y que no dependían de nada externo. Detalle del roster en "Roster de jugadores"; el rechazo es `PUT /api/admin/leagues/:id/decline-publish`, con botón "Rechazar solicitud" en `/admin` que **solo aparece si hay una solicitud pendiente** (`!is_public && publish_requested`) y pide un **motivo obligatorio**, porque el punto de rechazar en vez de ignorar es que el dueño sepa qué arreglar. No toca `is_public` ni borra nada: apaga `publish_requested`, le manda el motivo a la bandeja del dueño (tipo nuevo `league_publish_declined`, distinto de `league_unapproved`, que es ocultar una liga que ya era pública) y así el dueño puede volver a solicitarlo cuando corrija — el ciclo se cierra sin que nadie mande un WhatsApp. `ConfirmDialog` ganó una casilla opcional (`checkboxLabel`) para la acción con dos variantes; los cuatro llamadores que ya tenía no la pasan y no cambian en nada.
- **Borrado el roster "por equipo sin rama", que no era código muerto sino una trampa.** El panel de la liga tenía un botón "Roster" por equipo (del modelo de antes de la corrección "roster por rama") que daba de alta al jugador con `player_team_memberships.branch_id = NULL` — invisible después para **todas** las consultas del modelo actual, mientras el `GET` obsoleto sí lo mostraba. Se borró el botón en vez de repuntarlo porque el camino correcto ya existía en la misma pantalla: el chip "roster" del árbol Torneo → Categoría → Rama, que abre `BranchRosterModal` de esa rama. Se fueron con él `TeamRosterModal.jsx`, los tres endpoints obsoletos de `players.js` y sus tres funciones en `api/client.js` (81 líneas de backend). Detalle completo en "Roster de jugadores → Fuera de esta versión / pendiente". Las membresías huérfanas que ya existan siguen en la base: `backend/scripts/find-orphan-roster-players.mjs` las encuentra, **falta correrlo**.

- **Panel de trabajo del equipo (workspace) + cuotas del club a sus jugadores**: `/panel/equipo/:id` dejó de ser un editor de perfil y pasó a ser un espacio de trabajo con seis secciones (Resumen, Finanzas, Jugadores, Con la liga, Perfil, Administradores), con el logo y el **color del club** (`teams.brand_color`) como acento. Lo nuevo de fondo es **Finanzas**: el libro de cuotas **equipo → jugador** (`player_ledger_entries`) y el **flujo de conciliación** que faltaba — el papá abre un **estado de cuenta público sin cuenta** (`/cuenta/:token`), sube su comprobante, y el club lo confirma con un clic. Pieza clave: el **padrón del club** (`team_player_accounts`) es **independiente de los rosters de torneo** — un equipo sin liga, o al que su liga todavía no inscribe en ninguna rama, da de alta a su gente y le cobra igual. Detalle completo en la sección "Cuotas del club" del README. **Nota**: las tablas que este bullet nombra (`player_ledger_entries`, `team_player_accounts`) se reemplazaron después por `club_ledger_entries` y `club_members` — ver "Dos poblaciones distintas" en la misma sección.
- **Monitoreo de errores (Sentry)**: integrado en frontend (`frontend/src/main.jsx` + `ErrorBoundary.jsx`, variable `VITE_SENTRY_DSN`) y backend (`backend/src/instrument.js`, importado antes que nada más en `server.js`; `Sentry.setupExpressErrorHandler(app)` justo antes del manejador de errores propio; variable `SENTRY_DSN`). Verificado en producción (Render + Vercel) forzando un error real y confirmando que llegó a Sentry.
- **Páginas legales**: Términos de Servicio (`/terminos`) y Aviso de Privacidad (`/privacidad`) — `frontend/src/pages/TermsOfService.jsx` y `PrivacyPolicy.jsx`. **Actualizado (2026-09-16)**: los datos de quien opera el Servicio ya no están escritos a mano en cada página, viven en `frontend/src/config/legal.js`; mientras estén vacíos, los Términos no se publican y el Aviso omite las frases que dependen de ellos. Ver el bullet correspondiente al inicio de esta sección.
- **CI en GitHub Actions** (`.github/workflows/ci.yml`): en cada push/PR a `main` corre las pruebas unitarias de las dos puntas (`npm test`), el build del frontend (`npm run build`) y un chequeo de sintaxis de `backend/src`, `scripts/` y `tests/` (`node --check`, 47 archivos). Las pruebas van **antes** del build a propósito: tardan medio segundo y el build casi un minuto. No bloquea el deploy de Render/Vercel si falla — son procesos independientes, esto solo te avisa.
- **Bug corregido: registrar una liga daba 500.** `POST /leagues` (`routes/leagues.js`) tenía **19 placeholders para 18 columnas** en su `INSERT`, así que Postgres la rechazaba con "INSERT has more expressions than target columns" y ninguna liga nueva se podía crear. Preexistente y sin relación con la cobranza — se topó de frente al intentar crear una liga de prueba para el recorrido de punta a punta. **Revisar si alguien intentó registrar una liga y no pudo.**
- **Verificación de la sesión**: las dos suites de punta a punta corrieron contra una rama de Neon con **46 aserciones y 0 fallas**, y encima se hizo la **QA visual en navegador** — se revisó el panel del equipo, se confirmó que la tarjeta del estado de cuenta público se ve bien, y se mandó un **WhatsApp real** desde el panel (ese link se arma en el cliente y no pasa por el backend, así que ninguna prueba automática lo cubre). La rama de prueba se borró al terminar.
- **Dos suites de punta a punta** (`backend/tests/`, ver su README): ejercitan los dos libros contra un backend vivo apuntado a una rama de Neon, nunca a producción. No corren en el CI. Cubren lo único que no se puede revisar leyendo el código — que el saldo cuadre después de cancelar, rechazar y retirar. Fueron las que cazaron los dos bugs de arriba.
- **Conciliación en los dos libros**: quien paga ahora puede reportar su pago con comprobante y quien cobra lo confirma con un clic — el equipo hacia su liga (`POST /billing/teams/:id/report-payment`) y el jugador hacia su club. El pago nace `pending` y **no mueve el saldo** hasta que lo confirman; rechazarlo no genera ajuste (nunca entró al saldo) y quien lo reportó lo puede retirar si se equivocó. Esto era lo que quedaba "Fuera de la V1" de Cobranza.
- **Pasada de estilo al panel de cobranza de la liga**: `BillingLeaguePanel` adoptó las piezas que nacieron para el panel del equipo (`.data-table`, `ConfirmDialog`, `LedgerEntryList`, `utils/money.js`) y borró su copia de cada una — incluido el `window.confirm` del navegador para cancelar un movimiento contable y la clase `billing-table`, que no existía en ninguna hoja de estilo. Se le agregó la tira de KPIs (por cobrar, vencido, % al corriente) derivada de datos que el overview ya devolvía.
- **Cobranza liga → equipos ("estado de cuenta") — V1**: la liga registra desde `/panel/liga/:id/cobranza` lo que cobra cada semana a sus equipos (renta de campo, arbitraje, transmisión, inscripción, multas), lleva un **libro append-only** por equipo y ve el panorama de adeudos. El monto es **por equipo** (tabla con casilla por equipo + botón que lo calcula como cuota × # de partidos de ese equipo en la jornada). El representante del equipo ve su estado de cuenta **de solo lectura** en `/panel/equipo/:id/estado-de-cuenta` y recibe recordatorios (cargo nuevo / por vencer / vencido / pago registrado) en su bandeja. En esta V1 **solo la liga escribe** — no hay flujo de "el equipo reporta un pago". Detalle completo en la sección "Cobranza" del README.
- **Roster por plantilla de Excel**: además del alta manual jugador por jugador que ya existía, ahora se puede descargar (desde el modal de roster de un equipo dentro de una rama) una plantilla `.xlsx` con el logo de la liga, el logo del equipo y el contexto (Liga/Torneo/Categoría/Rama/Equipo) ya incrustados, llenarla y volver a subirla — solo agrega a los jugadores que todavía no estén en esa rama, nunca borra a nadie. Se agregó CURP a `players` y un botón de foto por jugador (Cloudinary). Detalle completo en la sección "Roster de jugadores" del README.
- **Equipos independientes (sin liga)**: un equipo ya se puede registrar directo desde `/registrar-equipo` sin pertenecer a ninguna liga de la plataforma (`teams.league_id` ahora es opcional). Usa el mismo mecanismo de verificación de identidad que cualquier otra organización (`organizations.is_verified`, admin desde `/admin`) — antes esa pestaña excluía a todos los equipos. Aparecer en el home es decisión propia del equipo (`show_on_platform`, interruptor sin aprobación de nadie, se prende/apaga desde su panel) y no limita ninguna otra función; un equipo de liga sigue apareciendo exactamente igual que antes, sin cambios. Detalle completo en la sección "Equipos independientes" del README.
- **Footer ya no se pinta negro por default**: `.footer` en `styles.css` tenía `background: #000` fijo, así que se veía como una barra negra sólida en cualquier página, sin importar si esa sección tenía o no un panel negro real detrás (ej. el Home, que no usa panel negro en ningún lado). Se cambió a `background: transparent` para que herede el fondo verde de cancha del `body`, igual que el resto del sitio.
- **Travelpayouts Drive removido de `frontend/index.html`**: ese script reescribía automáticamente los links salientes a marcas de viaje y podía insertar ofertas/contenido propio en la página — se quitó a petición explícita (no se quieren anuncios ni contenido que "salte" en el sitio), y porque Brave Shields (y listas de bloqueo tipo EasyPrivacy) lo bloqueaban de cualquier forma. **Efecto directo: el botón 🏨 Hotel en `MatchPage` dejó de generar comisión** — era el único mecanismo que agregaba el marcador de afiliado al link de Booking.com. El botón ✈️ Vuelo (widget de Aviasales) no se afectó — trae su propio marcador embebido, independiente de Drive. Detalle y alternativa sin Drive en "Monetización" del README.
- **Diagnóstico de pantalla en blanco en `localhost` (solo en dev, no afecta producción)**: `PrivacyPolicy.jsx` se importaba de forma estática en `App.jsx`. En dev, Vite sirve cada componente como su propio archivo (`/src/pages/PrivacyPolicy.jsx`), y Brave Shields bloquea por heurística cualquier URL que contenga la palabra "privacy" — al bloquearse ese import estático se rompía la carga de **toda** la app (pantalla en blanco). En producción no pasaba porque Vite empaqueta todo en un solo bundle sin nombres de archivo reconocibles, pero el riesgo estaba ahí para cualquier página que en el futuro se cargara distinto.
- **Code-splitting por ruta** (`App.jsx` + `vite.config.js`): todas las páginas excepto `Home` ahora se cargan con `React.lazy()` dentro de un `<Suspense fallback={<Loading />}>`, y los chunks resultantes se nombran con hash genérico (`chunkFileNames: 'assets/chunk-[hash].js'` en `vite.config.js`) en vez del nombre real de cada página — así ningún bloqueador puede tumbar una página por su nombre. Efecto medido con `npm run build`: el bundle principal bajó de 946 KB a ~300 KB; el resto se reparte en ~40 chunks pequeños que se descargan solo al entrar a esa página. Bonus: si algún chunk llega a fallar (bloqueado, red lenta), el `ErrorBoundary`/`Suspense` ya existentes lo contienen a esa sola página — TopBar, SponsorBar y footer siguen funcionando.
- **Panel negro (`dashboard-panel`) ahora envuelve el contenido de `Dashboard.jsx`, `LeagueStructurePanel.jsx` y `TournamentMatchesPanel.jsx`** — antes solo lo tenía `Dashboard.jsx` en parte de su contenido. **Verificado en navegador el 2026-09-17 para `Dashboard.jsx` y `LeagueStructurePanel.jsx`** (el panel se ve bien y el contenido no se desborda); `TournamentMatchesPanel.jsx` sigue sin verificarse, porque llegar a esa pantalla pide categoría, rama y partidos — ver "Pendientes abiertos" en el README (en los dos últimos archivos el `<div>` nuevo no reindentó el contenido interno — cosmético en el código fuente, no afecta el render).
- **Varios administradores por liga o equipo ("Invitar administrador")**: una liga o un equipo ya puede tener más de una persona con acceso simultáneo a su panel, no solo un dueño único — mismo mecanismo que ya existía para "entregar" un equipo a su representante, pero sin reemplazar a nadie. Nuevo tipo de invitación `org_admin` (`routes/invites.js`, columna `invites.organization_id`) que, al reclamarse, agrega a esa persona como fila nueva en `organization_members` en vez de sustituir al dueño actual. Nuevas rutas `GET/DELETE /organizations/:id/members` para listar y quitar administradores (no deja quitar al último — evita dejar la organización sin nadie). Botón "+ Invitar administrador" y la lista correspondiente viven en el componente nuevo `OrgAdminsPanel.jsx`, presente en el panel de equipo (`Dashboard.jsx`) y en el panel de liga (`LeagueStructurePanel.jsx`). Por ahora todos los administradores tienen el mismo permiso — no hay jerarquía de roles todavía (`owner`/`admin`/`editor` no se distinguen, ver `isOrgMember`).
- **Dos huecos corregidos para que lo anterior funcione de punta a punta**: (1) `GET /auth/me` calculaba `leagues`/`teams` solo por `owner_user_id` — alguien invitado como administrador nunca veía esa liga/equipo en "Mi panel" aunque el backend ya le diera permiso de editarla; ahora también cuenta la membresía activa en `organization_members`. (2) `POST /leagues` no creaba la fila en `organizations` ni el `organization_members` del dueño al momento de crear la liga (a diferencia de un equipo, que sí lo hacía desde siempre) — se quedaba así hasta el siguiente reinicio del servidor, que es cuando corre el backfill que lo completa; ahora una liga nueva nace con su organización y su dueño registrado de inmediato.
- **Pantalla vieja de liga retirada (`/panel/liga/:id`, modelo plano sin torneos)**: todo lo que hacía ya vivía en `LeagueStructurePanel.jsx` (`/panel/liga/:id/estructura`), la pantalla que de verdad se usa desde hace tiempo — se confirmó contra la base de datos que ninguna liga tenía ya partidos en el modelo viejo antes de quitarla. `Dashboard.jsx` bajó de ~800 a ~250 líneas (ahora solo sirve "Mi panel" y el panel de equipo). La ruta vieja redirige automáticamente a `/estructura` (`RedirectToLeagueStructure` en `App.jsx`) para no romper links guardados; el aviso "Abrir pantalla clásica" que apuntaba ahí también se quitó de `LeagueStructurePanel.jsx`.

### Cerrado y verificado

- **Los dos scripts de limpieza ya se corrieron contra la base real
  (2026-09-17)**, con el dueño de los datos confirmando que las dos filas eran
  suyas y de prueba:

  - `delete-orphan-roster-players.mjs`: borró la única membresía sin rama que
    quedaba (ZHAMIS TOLEDO, equipo BULLDOGS) y su fila en `players`, porque no
    estaba referenciado en ningún otro lado.
  - `cleanup-legacy-club-padron.mjs`: tiró `team_player_accounts` y
    `player_ledger_entries`, que tenían una cuenta y un cargo de prueba de $500
    en GRIZZLIES.

  Antes de confirmar se revisaron las llaves foráneas hacia `players`: son cuatro
  tablas, y ZHAMIS TOLEDO no aparecía en ninguna salvo su membresía rota, así que
  no se perdió nada en cascada. **El detalle que salió de esa revisión**: al
  momento de correrlos, `club_members` y `club_ledger_entries` (las tablas nuevas)
  estaban **vacías** — ese cargo de $500 nunca se migró, era el único dato de
  cuotas de club en toda la base. Por eso el borrado necesitaba una confirmación
  humana y no se hizo de corrido; el script avisa de esto a propósito.

  Reverificación después de correrlos, toda en verde: cero membresías sin rama,
  cero filas de ZHAMIS TOLEDO, las dos tablas viejas ya no existen, y
  `club_members`/`club_ledger_entries` siguen en su lugar. Quedaron dos filas en
  `players` sin ninguna membresía de roster (FERCHO BULLDOG y alfredo reyes): no
  las tocó ningún script porque no son membresías huérfanas sino jugadores sin
  membresía, no se ven en ninguna pantalla y no estorban.

- **QA visual del panel negro en `LeagueStructurePanel`** — **hecha en navegador
  (2026-09-17)**: el `.dashboard-panel` renderiza bien, el árbol crece dentro del
  panel sin desbordarlo y los modales (nuevo torneo, quitar administrador) se ven
  correctos. `TournamentMatchesPanel` sigue sin verificarse — llegar a esa
  pantalla pide categoría, rama y partidos, y la QA no llegó tan hondo (ver
  "Pendientes abiertos" en el README).

- **QA visual de "Invitar administrador"** — **hecha de punta a punta en
  navegador (2026-09-17)**, con dos cuentas de prueba y una liga desechable que
  se borró al terminar. Funciona: generar el link, reclamarlo con una segunda
  cuenta creada desde el propio link, verla aparecer en su "Mi panel" con acceso
  real, quitar a un administrador, y el candado del último administrador — que
  **no es solo visual**: el botón queda deshabilitado con su explicación en el
  tooltip, y el backend además responde 400 si se le pega directo. El link es de
  un solo uso y al reabrirlo dice "Esta invitación ya fue utilizada".

  **Dos cosas del mecanismo de invitaciones que salieron de paso** (ninguna es
  un bug abierto, pero conviene tenerlas escritas):
  - **El link se genera al ABRIR el modal, no al enviarlo** (`InviteAdminModal.jsx`
    lo pide en un `useEffect`). Abrir y cerrar sin mandar nada deja una
    invitación válida en la base. No se acumulan, porque `routes/invites.js`
    borra las no usadas de esa organización antes de crear la siguiente — la
    consecuencia real es que **generar un link nuevo invalida el anterior**, que
    es lo correcto pero no es obvio desde la pantalla. En desarrollo se ven DOS
    filas por cada apertura: `React.StrictMode` corre el efecto dos veces y las
    dos peticiones se pisan (ambas borran antes de que la otra inserte). Es
    ruido de desarrollo — en el build de producción StrictMode no duplica
    efectos — pero explica por qué en la QA apareció una invitación huérfana.
  - **Las invitaciones no caducan**: el esquema de `invites` no tiene
    `expires_at` y el único freno es `used_at`. Un link que nunca se usó sigue
    sirviendo indefinidamente, hasta que alguien genere otro para esa misma
    organización. Trade-off aceptable hoy (el link se manda por WhatsApp y se
    usa en el momento), pero si algún día se reenvía un chat viejo, ese link
    todavía funciona.
  **Pero salió un hueco de fondo, ver abajo.**
- **Quitar a quien registró la organización NO le quita el acceso** —
  **arreglado (2026-09-17)**. El problema: `middleware/ownership.js` autoriza con
  `isMember || owner_user_id === req.user.id`, y ese segundo término es un
  respaldo deliberado de la migración a `organization_members`. Consecuencia que
  el comentario no contemplaba: a quien **creó** la liga o el equipo no se le
  podía revocar el acceso — la pantalla lo quitaba de la lista y el diálogo decía
  "puedes volver a invitarla más adelante", pero su token seguía dando **200** en
  `GET /leagues/:id/tree` y en `GET /billing/leagues/:id/overview`, o sea también
  la cobranza.

  **Cómo se arregló, y por qué así.** Se revisó primero la base real: **cero**
  ligas y **cero** equipos dependen hoy del respaldo (todos los que tienen
  `owner_user_id` ya tienen su fila en `organization_members`), así que se podía
  quitar de los 18 puntos donde aparece. **No se hizo eso.** En vez de tocar 18
  sitios de autorización, se mantiene `owner_user_id` **sincronizado** con el
  administrador principal: el respaldo deja de ser puerta trasera porque siempre
  apunta a alguien que de todas formas tiene acceso, y la red de seguridad de la
  migración se queda intacta. Retirar el respaldo sigue siendo posible más
  adelante, pero ya como limpieza aparte y no como parte de un arreglo urgente.

  **Lo que se construyó** (`routes/organizations.js`, `OrgAdminsPanel.jsx`):
  - **`POST /organizations/:id/transfer-owner`** — cede el puesto de principal a
    otro administrador ya existente. Mueve el `role` de organization_members y el
    `owner_user_id` de la liga/equipo **en una sola sentencia con CTEs**: no en
    varias seguidas, porque `db.prepare` toma una conexión del pool por consulta
    y del otro lado hay un pooler en modo transacción, así que un BEGIN/COMMIT
    repartido no tiene garantizada la misma conexión. Solo lo puede hacer quien
    tiene el puesto — si no, un invitado podría nombrarse principal y después
    quitar a quien lo invitó.
  - **Al principal ya no se le ofrece "Quitar"**, en vez de ofrecerlo
    deshabilitado: un botón muerto no explica nada, y antes prometía algo que el
    backend no cumplía. El backend además responde `409` si se le pega directo.
  - **"Retirarme"** — quitarse a uno mismo siempre estuvo permitido por el
    endpoint; lo que faltaba era que surtiera efecto. Es el caso de quien registra
    el equipo donde trabaja (un coach) y **no quiere** acceso a las cuentas de
    dinero: cede el puesto al tesorero y se retira. El diálogo lo dice sin
    rodeos — se pierde el acceso al panel y a la cobranza.

  **Verificado de punta a punta** contra la base real, con dos cuentas de prueba
  y una liga desechable que se borró al terminar: roles iniciales correctos, el
  principal no se puede quitar ni quitarse (409 en ambos), un invitado no puede
  auto-nombrarse principal (403), el traspaso mueve rol **y** `owner_user_id`
  juntos, y después de retirarse la cuenta saliente recibe **403** en el panel y
  en la cobranza — donde antes recibía 200. Las 135 pruebas unitarias siguen en
  verde.
- **El registro de liga promete algo que no pasa** — **arreglado
  (2026-09-17)**. `RegisterLeague.jsx` decía "Tu liga aparecerá de inmediato en
  la página de inicio", y era falso: `leagues.is_public` nace en `FALSE`
  (`db.js`), el `INSERT` de `routes/leagues.js` no lo toca y la portada filtra
  `WHERE is_public = TRUE`. Comprobado creando una liga real: quedó
  `is_public=false` y no apareció en el listado público. Ahora el formulario dice
  lo que de verdad ocurre — que la liga empieza privada, que se puede cargar todo
  sin que nadie la vea, y que se publica cuando se pide desde el panel y el admin
  aprueba. El panel de la liga ya lo decía bien; el que prometía de más era este
  formulario.
- **Al aceptar una invitación no se sube el scroll** — **arreglado
  (2026-09-17)**, junto con el contraste de esa misma pantalla. La pantalla de
  éxito se pinta arriba, pero el navegador conservaba el scroll del formulario
  que acababa de desaparecer: lo primero que se veía era cancha vacía y parecía
  que el clic no había hecho nada (pasó en la propia QA). Ahora `InviteClaim.jsx`
  sube el scroll al llegar a éxito o a error. Y las **tres** pantallas de esa
  ruta (invitación, éxito y "ya fue utilizada") van dentro de `.dashboard-panel`
  como el resto del área con sesión — antes iban sueltas sobre el fondo de
  cancha, con el texto secundario en verde claro sobre verde. Verificado en
  navegador: `scrollY` pasa de 609 a 0 al aceptar.
- Revisar si alguien no pudo registrar su liga — **cerrado**. El bug de
  `POST /leagues` (19 placeholders para 18 columnas) está corregido.
  `scripts/diagnose-failed-leagues.mjs` quedó, pero **no sirve para contar
  intentos fallidos**: su primera versión listaba a los usuarios sin
  organización como sospechosos, y eso es ruido — en esta app la mayoría de las
  cuentas son de aficionados que entran por el calendario o la quiniela, y no
  tienen por qué administrar nada. El script ya no los lista.
- Configurar método de pago (payout) en Travelpayouts — **hecho**: ya está configurado el payout a PayPal.
- Botón de "Rechazar" una liga pendiente — **hecho (septiembre 2026)**, ver "Cambios recientes".

## Agosto 2026

- **Monetización de afiliados de viaje activada**: la plataforma ya genera comisión real sobre los botones de Hotel y Vuelo en `MatchPage`. Ver la sección "Monetización" del README para el detalle completo de cómo funciona y qué falta.
- **Travelpayouts Drive instalado** (`frontend/index.html`, `<script>` al inicio del `<head>`): convierte automáticamente los links salientes a marcas de viaje soportadas (ej. Booking.com) en links de afiliado, sin tocar el código de React que genera esos links.
- **Función de Vuelos construida** (antes solo era un comentario de "a futuro" en el código): nuevo componente `frontend/src/components/FlightSearchWidget.jsx` y utilidades nuevas en `matchServices.js` (`IATA_BY_CITY`, `iataForCity`). Al hacer clic en "✈️ Vuelo" en la tarjeta de un partido, se despliega un formulario de búsqueda de Aviasales embebido (vía Travelpayouts), con el destino ya puesto según la ciudad de la sede — el origen lo detecta Aviasales por la IP del usuario, y las fechas las ajusta el usuario a mano (el widget no acepta fecha por default; se le muestra la fecha del partido como referencia).
- El botón de Hotel (`buildHotelSearchUrl`) no cambió de código — sigue generando un link limpio a `booking.com/searchresults.html`; ahora es Drive quien le agrega el marcador de afiliado en el navegador del usuario.
- `buildFlightSearchUrl` y `ORIGIN_CITY_OPTIONS` en `matchServices.js` quedaron sin uso (eran de un primer approach con link directo + selector de ciudad de origen, reemplazado por el widget embebido). **Borrados en septiembre 2026** — nada los importaba. Lo que sí sigue vivo de ese archivo para vuelos es `IATA_BY_CITY` e `iataForCity()`, que es lo que `FlightSearchWidget` usa para resolver el destino.


## Julio 2026

- **Nuevo modelo de "Mi panel" — varias organizaciones por cuenta**: al crear una cuenta o iniciar sesión, ya no se entra directo al panel de una liga. `/panel` ahora muestra los logos de todas las ligas y equipos que administras (sin abrir ninguno automáticamente), cada uno con su propia URL (`/panel/liga/:id`, `/panel/equipo/:id`). Un clic abre su panel de trabajo; un segundo clic sobre el mismo logo lo cierra. Esto sienta la base para agregar más tipos de organización (empresa, medio) sin rediseñar de nuevo la navegación.
- **Pantalla "Registrar Organización"**: nuevo botón en el TopBar y nueva ruta (`/panel/registrar-organizacion`) desde donde se registran organizaciones nuevas. Por ahora solo tiene la opción "Registrar liga"; los demás tipos se agregan aquí más adelante.
- **Botón de notificaciones en el TopBar**: ícono nuevo (balón amarillo), con su propia página `/notificaciones` — todavía sin contenido conectado, es solo el punto de entrada.
- **Ligas nuevas quedan pendientes de aprobación**: al registrarse, una liga queda con `status = 'pending'` y no aparece en el sitio público hasta que un admin la aprueba desde `/admin` (pestaña "Ligas", botón "Aprobar"). El dueño puede seguir configurando su liga con normalidad mientras está pendiente.
- **Rediseño de la página pública de liga**: portada, logo, nombre, descripción, botones de "Compartir"/"Notificarme", pestañas (Categorías/Equipos/Sedes) y su contenido ahora viven dentro de un solo panel negro continuo. La foto de portada se muestra completa (sin recortar), en vez de forzarla a una altura fija.
- Arreglada la deformación de logos en las tarjetas de equipo cuando el nombre es largo (ya no se fuerza una altura fija a la tarjeta).
- `node_modules/` se sacó del control de versiones de Git.
- Endurecimiento de seguridad: CORS con whitelist, `JWT_SECRET` obligatorio (sin valor por defecto), rate limiting en login/registro, y reemplazo de la dependencia `xlsx` vulnerable (backend **y** frontend). Detalle completo en la sección "Seguridad" del README.
- Las migraciones de `db.js` usan un candado (advisory lock) para no chocar si algún día corren varias instancias del servidor a la vez.
- Se agregó `backend/.env.example` con los nombres de todas las variables de entorno necesarias (sin valores reales).
