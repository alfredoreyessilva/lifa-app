# Pruebas del backend

Hay dos tipos y la diferencia importa: **unas corren solas en el CI y las
otras no pueden**.

| Carpeta | Qué son | ¿Corren en el CI? |
|---|---|---|
| `unit/` | Pruebas de funciones puras, sin base de datos ni red | **Sí**, en cada push |
| `*.e2e.mjs` | Recorridos de punta a punta contra un backend vivo | No — necesitan Postgres |

## Las que corren solas — `unit/`

```
cd backend
npm test
```

Usan el runner que ya trae Node (`node --test`), sin Jest, Vitest ni ninguna
dependencia nueva. Tardan menos de un segundo y no necesitan variables de
entorno, así que el CI las corre en cada push (ver `.github/workflows/ci.yml`).

| Archivo | Qué cubre |
|---|---|
| `unit/timezones.test.mjs` | Conversión hora local ↔ UTC: el desfase de cada zona, que Tijuana sí tenga horario de verano y el resto de México no, la medianoche, y el viaje redondo en las 36 zonas |
| `unit/esquema.test.mjs` | Que todos los archivos de `config/schema/` se corran, en el orden de su número, y que ningún paso use una tabla que todavía no existe: las dos cosas pasarían sin error al arrancar |
| `unit/arranque.test.mjs` | Que los 300 pasos del esquema viajen en un solo mensaje y en su orden, que la falla que regresa se anote con su paso y la que se espera no, y que si el viaje truena el arranque lo diga. Con una conexión de mentira: que Postgres los corra bien se comprueba contra una rama de Neon |
| `unit/validation.test.mjs` | Los validadores de correo, URL y links de Google Maps — incluido que `javascript:` no pase |
| `unit/invitaciones.test.mjs` | Cuánto vive un link de invitación: que uno caducado diga que caducó y no que alguien lo usó, que la vigencia se compare en SQL con `LOCALTIMESTAMP` (la columna es TIMESTAMP sin zona) y la nota de "para quién" |
| `unit/bandeja.test.mjs` | "Mis notificaciones": quién lee cada aviso de una organización (el coach ningún aviso de dinero, el tesorero de la liga el pago que le toca confirmar, lo no clasificado solo los dueños), y cuándo salen los avisos de lo que sigues — "próximo" una hora antes, nada de antes de que empezaras a seguir, un aviso por partido aunque lo sigas dos veces, "marcador final" solo cuando el partido terminó. Y los de tus predicciones: el resultado, el cierre de jornada (jornada que no cierra con un partido sin marcador, perder el 1.º sin haber votado, la quiniela) y el recordatorio de votar; y los partidos nuevos para predecir (una tanda es un aviso, solo lo que apareció después de tu primer voto, lo que todavía se puede votar, y que el recordatorio no repita lo que ese aviso anuncia — con el caso real de ONEFA del 7 de noviembre). Y qué cuenta el balón: un aviso calculado que nace con hora del pasado es nuevo si no estaba cuando abriste la bandeja; uno de organización, no, y un mensaje de CFBAMX a una persona tampoco: cuenta solo por la marca, como una fila |
| `unit/rankingPredicciones.test.mjs` | El orden del ranking de predicciones (el mismo que tenía el concurso), que un empate exacto comparta lugar, la tabla tal como estaba en cada corte de jornada, y los hitos: el mejor umbral cruzado y solo con más participantes que el umbral |
| `unit/plays.test.mjs` | La aritmética de acreditación de la **NCAA**: que una captura no sea intento de pase, que se parta entre los taqueadores, que los dos puntos no entren en los totales individuales, y que un partido en `scoring` no derive box score |
| `unit/sesiones.test.mjs` | Cuándo deja de servir una sesión después de cambiar la contraseña: que el token de antes no pase, que el que se entrega al cambiarla no nazca revocado (se compara al segundo, no al milisegundo), que quien nunca la cambió no pierda nada, y que un `iat` raro falle cerrado |
| `unit/orgVisibility.test.mjs` | Publicar y verificar una organización: que una recién registrada, o una fila a medias, sea privada; que ni publicado sin verificar ni verificado sin publicar deje transmitir a un medio, ni poner premios a una tienda; que la versión SQL pida lo mismo; y que una liga o un equipo nunca se oculten por `organizations.is_public` |
| `unit/premios.test.mjs` | Los premios por acertar: que el código de un ganador sea el mismo cada vez (no se guarda: si cambiara, todos los repartidos dejarían de valer) y distinto entre personas y entre premios; que se lea como venga tecleado —minúsculas, espacios, sin guiones, la O por el cero— sin que una firma incompleta se lea como la de otro premio; la vigencia en días desde que terminó el partido; usado, vencido y vigente; los rangos de lo que se valida, que son los del esquema; que el secreto no salga en lo que viaja; y que el interruptor solo prenda con `on` |
| `unit/compras.test.mjs` | Las compras en la vitrina: qué se puede comprar, las tallas y sus existencias, que el carrito se cobre al precio de hoy y no al que mande el navegador, el envío, la comisión, lo que le falta a una tienda para vender, los datos de quien compra, el estado de un pedido como la cuenta de sus renglones y lo que la tienda puede hacer en cada uno. De Mercado Pago, lo que no toca la red: las llaves cifradas que no se abren alteradas, el `state` firmado que vence a los 10 minutos, la firma del aviso, que un pago solo cuente con la referencia, la moneda y el monto del pedido, y que sin una sola variable las compras no existan. Y que las listas viajen igual en el esquema, el backend y el frontend (regla 6) |
| `unit/mensajeDeCfbamx.test.mjs` | Un mensaje de CFBAMX a una persona: que el botón solo lleve a WhatsApp o a una pantalla de la app —ni `javascript:`, ni `http`, ni `//otro-sitio`, ni un `wa.me` falso—, porque se pinta como `href` en la bandeja de alguien; que un campo de más en el .json sea un error (la cuenta va en `--para`), lo que falta o se pasa, y lo que se guarda en `notifications.data` |
| `unit/enlaceDeEquipos.test.mjs` | Qué equipo es cada nombre de un partido: que la consulta de `utils/enlaceDeEquipos.js` pida primero la categoría y luego el nombre, que resuelta con las columnas del partido no lleve ni un parámetro —se pega dentro del UPDATE de "Publicar todos" y del enlace al dar de alta un equipo, y uno de más correría la numeración de toda la sentencia—, el orden (miembro de la liga, invitado al torneo, inscrito en una rama, y a empate el id menor), que dónde juega un equipo no salga de quién lo creó, y que no lleve comentarios SQL |
| `unit/leagueInvites.test.mjs` | La invitación de una liga a un equipo que ya existe: quién contesta (el equipo si ya se administra solo; si no, la liga que lo creó), a quién se puede invitar, que un equipo que no se ve conteste lo mismo que uno que no existe, que invitar y contestar sea solo del dueño y del administrador, que la liga reciba al equipo sin los ajustes de las cuotas de su club (y que un ajuste nuevo no se escape de esa lista), y que "Mostrar en el home" valga aunque el equipo juegue en una liga sin publicar |

Por qué estas y no otras: son las funciones que **se pueden** probar sin
levantar nada. Todo lo demás en `src/` toca Postgres en la primera línea, y
para eso están las suites de abajo.

El frontend tiene sus propias pruebas equivalentes en `frontend/tests/unit/`
(dinero, estado de partido, validación de formularios y presentación), y una
de ellas cruza a propósito con el backend: verifica que la lista de zonas
horarias que el backend acepta y la lista de etiquetas que el frontend sabe
mostrar no se separen.

## Las de punta a punta

No son unitarias y no corren en el CI: son once scripts que ejercitan contra
un backend vivo lo único que de verdad no se puede revisar leyendo el código —
que el saldo cuadre después de cancelar, rechazar y retirar, que un lote
reenviado no duplique nada, y que veinte intentos simultáneos contra un código
no consigan veinte comparaciones.

| Script | Qué cubre |
|---|---|
| `billing-player.e2e.mjs` | equipo → jugador: padrón sin liga, cuotas, estado de cuenta público, conciliación |
| `billing-league.e2e.mjs` | liga → equipo: cargos, reporte del equipo, confirmar/rechazar/retirar |
| `invites-roles.e2e.mjs` | los dos tipos de link, cada uno con sus reglas: la **entrega** de un equipo (una sola viva, generar otra mata la anterior, se entrega una vez) y la **invitación con rol** (varias vivas a la vez, lista de pendientes, cancelar una sin tocar a las otras, el link de dueño que un admin no ve, 409 sin gastar el link a quien ya es miembro, cambiar un rol con `PATCH`). Las dos caducan a los 7 días (se envejece `created_at` en la base para probarlo). También quién queda de alta en `organization_members`, a quién le toca 409, 403 o 200, y desde el 2026-09-21 el candado de **eliminar un equipo**: que uno sin entregar sí se borre aunque deba dinero, y que uno entregado no se borre aunque no deba nada (desde el 2026-12-29 la liga recibe 403: ya no tiene permisos sobre él). Desde el 2026-09-24, "Mis notificaciones": qué aviso lee cada rol, que el balón cuente por persona y no por organización, que ajustar las casillas de "Seguir" no reinicie la fecha del seguimiento, y que capturar un marcador le llegue a quien sigue el partido — desde el 2026-09-27, solo cuando el partido terminó. Desde el 2026-10-08, el **playbook**: que lo abran dueño, administrador y coach y nadie más (ni el tesorero, ni el editor de roster, ni la liga), que el coach renombre y borre lo que subió otro, que la imagen de otro equipo no se alcance cambiando el id, y una subida **real** a Cloudinary que la misma suite borra (se salta sola si el backend no tiene Cloudinary). Ojo: el `.env` local usa la **misma cuenta de Cloudinary que producción** (medido el 2026-10-08); la suite borra lo que sube, pero si se cae a la mitad deja un PNG de 1×1 en `lifa-app/playbook`. Desde el 2026-10-29, **publicar y verificar una organización** (sección 18): que un medio nazca privado; que privado no salga en el directorio ni abra su página o su catálogo a quien no lo administra (404); que "Marcar verificada" ya no publique; que un medio necesite las dos cosas para transmitir y que ocultarlo lo saque del partido sin borrar su fila; y que liga y equipo den 400. Al final lo deja privado otra vez, para no sembrar medios de prueba en el home de la rama; y **salir** (sección 24): un dueño que se retira o que quita a otro, el único que no puede, dos que se retiran al mismo tiempo, los links que se cancelan y el aviso a quienes se quedan; y los **links de entrega** de quien sale (sección 25): cuándo se cancelan y cuándo no, de qué equipos, y usar uno en el instante en que se cancela |
| `plays.e2e.mjs` | estadísticas por jugada: que reenviar el mismo lote sea gratis, que la cascada dé un solo box score, que dos capturistas no se pisen, que una jugada no acepte a un jugador que no es de ninguno de los dos equipos, y que las reglas de la NCAA sobrevivan el viaje por la base |
| `pase-de-lista.e2e.mjs` | el pase de lista (desde el 2026-12-06, PD-25): que lo lea la liga con sus dos equipos y el equipo solo el suyo y sin botones (el coach sí, el tesorero no, nadie de la liga vecina); que solo la liga marque; los cinco casos del `PUT` —marcar, repetir el mismo envío sin dejar una fila de más, corregir, ignorar a un jugador del rival, desmarcar al que no viene y vaciar con una lista vacía— y lo que se rechaza entero sin tocar una fila; un partido a medio conectar y uno sin rama; la lista **de la fecha del partido** cortada en hora de México (una baja de hoy sigue en el partido de hoy a las 8 pm, que en UTC ya es mañana), quien ya tiene marca aunque lo hayan dado de baja, y quien vuelve a darse de alta una sola vez; un envío viejo de la cola sin señal con un alta ya borrada; el acumulado en tres cifras y sin porcentaje, **comparado contra la suma de las listas de cada partido**; que ni el roster publicado ni la tarjeta traigan la asistencia; y un jugador con renglón en dos rivales, cuya marca es del equipo que la puso (la suite lo escribe en la base, como lo dejaba la ruta que movía jugadores). Desde el 2026-12-29 (sección 10), que nadie se lleve a un jugador por su id: la ruta de traspasos ya no existe, y no se le anotan estadísticas a quien no está ni estuvo en ese roster. Da de alta seis cuentas. Contra el código de antes de ese día marca 8 fallas |
| `billing-multiliga.e2e.mjs` | un equipo en DOS ligas: que los dos libros no se mezclen, que no se adivine de cuál liga es un pago, y que sacarlo de un roster no le esconda la deuda. Desde el 2026-12-29 (PD-07) también cómo entra a la segunda: que ya no se pueda agregar sin preguntarle; que la búsqueda no enseñe un equipo de una liga sin publicar, ni sus datos de contacto; que lo inviten, y que conteste la liga que lo creó mientras no lo entrega y después solo él, también con una invitación que ya estaba pendiente; cancelar, no aceptar y volver a invitar; que entregado, la liga que lo creó ya no edite su perfil ni vea su cuenta ni su roster en la otra; que a ninguna liga le lleguen los ajustes de las cuotas del club; que nadie elimine un equipo que ya juega en otra liga; y que el que decidió salir en el home no desaparezca por entrar a una liga sin publicar. Da de alta tres cuentas |
| `recuperar-contrasena.e2e.mjs` | "¿Olvidaste tu contraseña?": la misma respuesta exista o no la cuenta, un código equivocado que gasta un intento y dice cuántos quedan, que solo cuente el código más reciente, que ni el correcto sirva agotado o vencido, **veinte intentos simultáneos desde veinte IP que consiguen cinco comparaciones**, el tope de cinco códigos por hora, y al canjearlo: la contraseña nueva, el correo verificado, los códigos borrados, el token de antes rechazado —también por `optionalAuth`— y el que se entrega aceptado. Además, que un cambio escrito directo en la base (como lo haría otra instancia) saque el token sin pasar por la caché, y que una cuenta de Google se pueda poner contraseña. **Necesita el backend con `EMAIL_TRANSPORT=log`** |
| `predicciones.e2e.mjs` | los avisos de tus predicciones en "Mis notificaciones": que el marcador parcial no califique a nadie, que "Finalizar" deje la hora en que terminó, el resultado de cada voto con cuánta gente votó igual, un solo aviso si además sigues el partido, tu lugar al cerrar la jornada (el mismo número que la pestaña Ranking) y el de tu quiniela, el recordatorio de votar que se quita solo al votar, y que una jornada que se destraba después de que abriste la bandeja —se pospone el partido que la detenía— prenda el balón aunque cierre con una hora anterior; que un acierto en playoff valga 2 puntos y se cuente igual en el ranking público y en la quiniela; y los partidos nuevos para predecir: un aviso por tanda que crece y vuelve a prender el balón, que baja al votar y se quita solo, y un borrador que aparece cuando se publica —con "Publicar" y con "Publicar todos", que dejan su evento `published`— y no cuando se capturó. Desde el 2026-12-01 (sección 10), **un mensaje de CFBAMX a una persona, con `scripts/mandar-mensaje.mjs` de verdad**: simular no escribe; le llega solo a ella, como nuevo y en el balón; la misma clave corrige el texto sin duplicar ni volver a salir como nuevo; un botón con `javascript:`, la cuenta dentro del .json o una cuenta que no existe no mandan nada; `--quitar` lo quita, y borrar la cuenta se lo lleva. Para el catálogo y el borrado hace admin a la cuenta de su liga (1 login), y al final la regresa a su rol |
| `premios.e2e.mjs` | los premios por acertar: que una tienda sin publicar o sin verificar no los ponga, ni en un borrador, un amistoso, un partido de una liga privada o uno que ya empezó, ni con un producto ajeno, oculto o inactivo; uno por tienda por partido; retirarlo antes del partido y no después; que solo entren dueño y administrador de la tienda; que el premio llegue en el aviso del resultado y en "Mis premios" solo de quien acertó, con su código y su vencimiento; que la tienda vea cuántos y nunca quiénes; cobrar el código una sola vez —también con dos cobros al mismo tiempo—, escrito como venga, sin que otra tienda ni un código inventado pasen; que corregir el marcador mueva el premio y deje lo ya cobrado; el vencido; y que quitarle la verificación a la tienda esconda sus premios y devolvérsela los regrese. Y el interruptor, que es un botón del Panel Admin: la suite lo prende con su propia cuenta de admin en su primer paso, y al final prueba que solo el admin lo mueve, que apagados los premios no salen en el partido, en el aviso ni en "Mis premios" y que la tienda recibe 404, que prendidos vuelven sin que se haya borrado nada, y que apagarlo dos veces deja una sola fila. Al final oculta sus tiendas y su liga y deja el interruptor como lo encontró |
| `compras.e2e.mjs` | las compras en la vitrina, contra un **Mercado Pago de mentira** (`fakes/mercadoPago.mjs`) que la misma suite levanta en el 4200: que solo un dueño de verdad conecte Mercado Pago —ni el administrador de la tienda ni el admin de CFBAMX—, con un `state` que no sirve en otra tienda ni en manos de otra persona; qué le falta a una tienda para vender; comprar sin cuenta y con cuenta en las tres entregas; crear un pedido en una sola sentencia; pago aprobado, pendiente en OXXO y rechazado, y el regreso de Mercado Pago sin aviso; que un aviso repetido no descuente dos veces y que dos pagos de la última pieza dejen "Sin existencias" y no un número negativo; existencias por talla; el vencido a las 72 horas sin escribir nada; cancelar con reembolso, que regresa lo que salió; quién ve qué; la comisión; apagadas, que nadie compre y lo pagado siga; y desde el 2026-11-14 (sección 18b) que un pedido sin pagar de una conexión anterior ya no ofrezca pagar. Al final oculta sus tiendas y su liga y deja el botón y la comisión como los encontró. **Necesita el backend con las variables `MP_*` de su cabecera**, apuntando al 4200 |
| `enlace-de-equipos.e2e.mjs` | un partido y sus equipos, en los momentos en que se enlazan: el Excel del torneo con un archivo de verdad (Águilas entra enlazado; Borregos, que todavía no existe, en texto, también escrito en minúsculas), crear el equipo en la liga (enlaza sus partidos en los dos torneos de la liga y no el de la liga vecina que se llama igual), un invitado de antes a un torneo (ese torneo y nada más), invitar a la liga a uno que ya existía (se enlaza cuando acepta, no antes), inscribirlo en una rama (un partido viejo sin id se enlaza; un equipo que no es de la liga no se puede inscribir), "Publicar todos" (enlaza lo que falte, publica también el que no coincide con nadie y deja cada evento `published`), el Excel de una categoría con un invitado de otra liga, y crear y editar a mano como siempre. Al final, que la ruta del botón "Conectar equipos con sus partidos" ya no exista y que el pase de lista diga cómo se conecta un partido. Desde el 2026-12-06 (sección 12, PD-15), **guardar la ficha de un equipo es todo o nada**: un color mal escrito contesta 400 sin guardar el nombre, la ciudad ni la descripción; con el color bien se guardan las tres escrituras (el equipo, su color y su organización); un PUT que no menciona el color no lo borra y "Quitar" lo vacía. Contra el código de antes de ese día, la sección 12 marca 1 falla: el nombre y la ciudad quedaban guardados con el 400. Desde el 2026-12-29 (sección 13), **editar un partido no le quita su equipo**: capturar el marcador de uno que se cambió el nombre, o que la liga ya sacó, lo deja enlazado y en la tabla, aunque otro equipo se llame ahora como él antes; y si la liga sacó a un equipo repetido, al editar el partido cuenta para el bueno. Con la búsqueda de antes, esa sección marca 8 fallas. Desde ese mismo día (sección 14, PD-56), **un partido no sale de su liga**: crear o editar con la categoría, la rama, la sede, el grupo, la conferencia o la fase de la liga vecina contesta 400 y no guarda nada, ni el marcador que viniera en la misma petición; tampoco la rama de otra categoría de la misma liga, ni un id que no lo es; con lo de su liga se crea, se muda de categoría y se vacía como siempre; y a uno que ya traía una sede ajena se le puede capturar el marcador. Contra el código de antes marca 22 fallas. Da de alta **una** cuenta. Contra el código de antes del 2026-12-02 marca 13 fallas |

Las dos de cobranza **no** cubren nada de roles ni de fronteras: las dos usan
un equipo independiente cuyo dueño es el propio actor, así que nunca hay una
liga entregando un equipo ni intentando entrar donde no le toca. Eso es lo que
cubre la tercera, y por eso existe.

La cuarta cubre lo que ninguna prueba unitaria alcanza a tocar: la idempotencia
del lote vive en un `ON CONFLICT` de Postgres, no en JavaScript. Ya se pagó por
tenerla — encontró que el `PUT` que corrige una jugada la dejaba **sin ningún
participante**, porque el `DELETE` y el `INSERT` compartían snapshot dentro de
la misma sentencia y ninguno de los dos fallaba.

### Cómo correrlos

**Nunca contra producción.** Crea una rama en Neon (Branches → New branch), que
es una copia copy-on-write instantánea, y apunta ahí:

```powershell
cd backend
$env:DATABASE_URL = "<cadena de la rama>"
$env:PORT = 4100
$env:EMAIL_TRANSPORT = "log"   # solo lo pide recuperar-contrasena; a las demás no les estorba
node src/server.js          # en una terminal
node tests/billing-player.e2e.mjs   # en otra, con las mismas variables
node tests/billing-league.e2e.mjs
node tests/invites-roles.e2e.mjs
node tests/plays.e2e.mjs
node tests/pase-de-lista.e2e.mjs
node tests/billing-multiliga.e2e.mjs
node tests/predicciones.e2e.mjs
node tests/premios.e2e.mjs
node tests/recuperar-contrasena.e2e.mjs
node tests/enlace-de-equipos.e2e.mjs
```

`compras.e2e.mjs` pide además que el backend le hable a su Mercado Pago de
mentira, que la propia suite levanta en el 4200 (nada más puede estar usando ese
puerto):

```powershell
$env:MP_API_BASE = "http://localhost:4200"
$env:MP_CLIENT_ID = "cfbamx-pruebas"
$env:MP_CLIENT_SECRET = "secreto-de-pruebas"
$env:MP_WEBHOOK_SECRET = "avisos-de-pruebas"   # también en la terminal de la suite
$env:MP_TOKEN_KEY = "llave-de-pruebas"
$env:SITE_URL = "http://localhost:5173"
$env:API_PUBLIC_URL = "http://localhost:4100"
node src/server.js
node tests/compras.e2e.mjs                    # en la otra terminal
```

Cada pedido y cada cuenta de esa suite sale con su propio `X-Forwarded-For`, así
que no gasta el cupo de las demás.

`EMAIL_TRANSPORT=log` hace que el backend se comporte como si pudiera mandar
correos sin mandar ninguno: anota en la consola a quién iba, sin el código, y la
suite lo lee de la base. Sin esa variable, `recuperar-contrasena` recibe 503 en
su primer paso y lo dice. En Render no se define nunca.

`DATABASE_URL` hay que ponerla **en las dos** terminales: los scripts abren su
propio pool para mirar la base por debajo y **no** leen el `.env` (no importan
`dotenv`). Sin ella intentan un Postgres local y fallan con `ECONNREFUSED` en
el 5432, que se lee como si la base estuviera caída y no lo está.

Cada script crea su propio usuario, equipo y jugadores, así que se pueden correr
varias veces sin arrastrar estado. Salen con código 0 si todo pasa.

`npm test` **no** los incluye: el patrón que usa es `tests/unit/*.test.mjs`, así
que un `npm test` por accidente nunca va a intentar hablarle a una base de datos.

### Si ves un 429

`reportPaymentLimiter` permite 10 reportes cada 15 minutos por IP y la suite de
jugador gasta 4 por corrida: a la tercera seguida se activa. Es el limitador
funcionando, no un fallo. El conteo vive en memoria del backend — reinícialo y
vuelve a correr.

Lo mismo con `authLimiter` (20 cada 15 minutos, compartido por registro, login
y recuperar la contraseña): dos suites seguidas registran cuentas suficientes
para que la tercera reciba 429 en `/auth/register`. El 2026-10-17 alcanzó con
reiniciar el backend cada dos suites. `recuperar-contrasena` no cuenta: manda
su propio `X-Forwarded-For` (el backend confía en un proxy) y no se gasta el
cupo de las demás.

## Qué encontraron estas pruebas

1. **Un pago rechazado inflaba el saldo.** Al rechazar un pendiente se le ponía
   `status='void'`, y como la regla del saldo solo descartaba `'pending'`, ese
   pago empezaba a sumar sin tener ajuste que lo revirtiera. De ahí vienen los
   estados `'rejected'` y `'withdrawn'`, separados de `'void'`.
2. **Registrar una liga estaba roto** (`POST /leagues` daba 500): la `INSERT`
   tenía 19 placeholders para 18 columnas. Bug preexistente, sin relación con la
   cobranza — se topó de frente al querer crear una liga de prueba.
3. **El acumulado del pase de lista contaba un partido menos** (2026-12-06). La
   lista de un partido enseña a quien ya tiene marca aunque lo hayan dado de baja
   antes de esa fecha; el acumulado escribía la misma regla sin esa condición, y
   "sin marcar" salía de menos. Lo encontró `pase-de-lista.e2e.mjs` al sumar las
   listas de cada partido y compararlas con el acumulado: son dos consultas con
   la misma regla escrita dos veces, y solo contra la base se ve si dicen lo
   mismo.
4. **Capturar un marcador podía sacar un partido de la tabla** (2026-12-29). Al
   editarlo se buscaba otra vez a los dos equipos por nombre, y el que se cambió
   el nombre o salió de la liga se quedaba sin enlace. Salió al escribir la
   sección de los partidos de un equipo que entra a una liga por invitación y
   luego sale de ella.
