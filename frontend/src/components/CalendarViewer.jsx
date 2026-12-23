import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { getMatchStatus, partidoProximo, partidoSiguiente } from '../utils/matchStatus.js';
import { groupByJornada, jornadaDateRange, jornadaLabel, ordenarCalendario } from '../utils/matchDisplay.js';
import { shareLink } from '../utils/share.js';
import { generateSeasonCard } from '../utils/seasonShareCard.js';
import { generateWeekCard } from '../utils/weekShareCard.js';
import MatchCard from './MatchCard.jsx';
import CalendarImageButton from './CalendarImageButton.jsx';
import CalendarRanking from './CalendarRanking.jsx';
import PoolRanking from './PoolRanking.jsx';
import TeamStrip from './TeamStrip.jsx';
import { IconoMapa } from './MatchIcons.jsx';
import { matchInConference } from '../utils/matchScope.js';

// Visor de calendario reutilizable: las pestañas, el bloque "Ver por: completo /
// jornada / equipo / sede / grupo" + las tarjetas de partido. Antes vivía solo dentro
// de CalendarPage.jsx (calendario por categoría, modelo viejo); se sacó a
// su propio componente para poder usarlo también en el calendario público
// de una Rama dentro de un Torneo, sin repetir esta lógica dos veces.
//
// El padre (CalendarPage.jsx, o la pantalla de Torneo) sigue siendo
// responsable del <div className="container">, el breadcrumb, y de pedirle
// los `matches` al backend — este componente solo pinta y filtra.

const partidos = (n) => `${n} partido${n !== 1 ? 's' : ''}`;

// Lleva a un elemento y lo sostiene ahí un momento. Las tarjetas fuera de pantalla
// no se calculan (content-visibility) y su altura es estimada: un salto suave las
// iba calculando al pasar y el destino se le movía, y en un teléfono "Ver bracket"
// se quedaba 900 px antes. De un brinco las de en medio no se tocan, y sostenerlo
// corrige lo que empujan las de alrededor al calcularse.
function llevarA(elemento, block) {
  const hasta = performance.now() + 400;
  const ajustar = () => {
    elemento.scrollIntoView({ block });
    if (performance.now() < hasta) requestAnimationFrame(ajustar);
  };
  ajustar();
}

function llevarAlPartido(id) {
  const tarjeta = document.getElementById(`partido-${id}`);
  if (!tarjeta) return;
  llevarA(tarjeta, 'center');
  tarjeta.querySelector('a')?.focus({ preventScroll: true });
}

function getJornadas(matches) {
  const seen = new Set();
  return matches
    .filter((m) => m.week_label)
    .reduce((acc, m) => {
      const key = m.week_label;
      if (!seen.has(key)) { seen.add(key); acc.push({ key, label: jornadaLabel(key) }); }
      return acc;
    }, [])
    .sort((a, b) => {
      const na = parseInt(a.key), nb = parseInt(b.key);
      if (!isNaN(na) && !isNaN(nb)) return na - nb;
      return a.label.localeCompare(b.label);
    });
}

// El logo de local manda: el de visitante mira hacia el otro lado, y en la lista
// de equipos los cascos saldrían encontrados según quién jugó primero de qué.
function getEquipos(matches) {
  const equipos = new Map();
  for (const m of matches) {
    const local = equipos.get(m.home_team);
    if (!local || local.deVisita) {
      equipos.set(m.home_team, { name: m.home_team, logo: m.home_logo_url, color: m.home_brand_color });
    }
    if (!equipos.has(m.away_team)) {
      equipos.set(m.away_team, { name: m.away_team, logo: m.away_logo_url, color: m.away_brand_color, deVisita: true });
    }
  }
  return [...equipos.values()].sort((a, b) => a.name.localeCompare(b.name));
}

// Solo toma en cuenta sedes reales (creadas desde el panel y asignadas a un
// partido vía venue_id) — el texto libre viejo (m.venue) ya no se usa aquí,
// así se eliminan los duplicados causados por escribir la misma sede distinto.
function getSedes(matches) {
  const seen = new Map();
  for (const m of matches) {
    // Se exige también m.venue_name (no solo el id): un venue_id puede
    // apuntar a una sede que ya no tiene nombre resuelto (por ejemplo, un
    // JOIN que no encontró coincidencia), y sin este chequeo esa entrada
    // entraba al mapa con "name: undefined" y tronaba más abajo en el
    // .sort() con "Cannot read properties of undefined (reading
    // 'localeCompare')" — exactamente el crash que tumbaba toda la app al
    // navegar al calendario.
    if (m.venue_id && m.venue_name && !seen.has(m.venue_id)) {
      seen.set(m.venue_id, m.venue_name);
    }
  }
  return Array.from(seen, ([id, name]) => ({ id, name }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

// Grupos reales de la categoría (ej. "Conferencia 14 Grandes"), asignados
// vía group_id — igual patrón que sedes. Incluye también group_id_2, para
// que un partido interconferencia aparezca en las dos listas de grupo.
function getGrupos(matches) {
  const seen = new Map();
  for (const m of matches) {
    // Mismo chequeo que en getSedes: id sin nombre resuelto no entra al
    // mapa, para no tronar en el .sort() de abajo.
    if (m.group_id && m.group_name && !seen.has(m.group_id)) {
      seen.set(m.group_id, m.group_name);
    }
    if (m.group_id_2 && m.group_name_2 && !seen.has(m.group_id_2)) {
      seen.set(m.group_id_2, m.group_name_2);
    }
  }
  return Array.from(seen, ([id, name]) => ({ id, name }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

// Conferencias reales de la rama (ej. "Conferencia Norte"). El backend ya las
// manda resueltas: deduce la conferencia de un partido a partir de la que
// tienen asignada sus equipos (ver backend utils/matchScope.js). Incluye
// conference_id_2, que solo viene cuando el local y el visitante son de
// conferencias distintas — así un partido interconferencia aparece en las dos
// listas, igual que ya pasaba con group_id/group_id_2.
//
// NO QUITAR el chequeo del nombre además del id. Hubo un crash que tumbaba
// TODA la app (no solo esta página, porque revienta durante el render) cuando
// llegaba un conference_id sin su conference_name: la entrada entraba al mapa
// con nombre `undefined` y el .sort() de abajo truena con "Cannot read
// properties of undefined (reading 'localeCompare')". Hoy el backend sí
// resuelve el nombre en las tres consultas públicas, pero un endpoint que se
// agregue mañana sin la derivación volvería a mandar el id pelón — y este
// chequeo es lo único que separa eso de una app caída.
function getConferencias(matches) {
  const seen = new Map();
  for (const m of matches) {
    if (m.conference_id && m.conference_name && !seen.has(m.conference_id)) {
      seen.set(m.conference_id, m.conference_name);
    }
    if (m.conference_id_2 && m.conference_name_2 && !seen.has(m.conference_id_2)) {
      seen.set(m.conference_id_2, m.conference_name_2);
    }
  }
  return Array.from(seen, ([id, name]) => ({ id, name }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

// Texto del botón "Compartir" según la vista y selección actuales.
// Devuelve null cuando el botón debe estar oculto.
function getShareLabel(view, selected) {
  if (view === 'completo') return 'Compartir calendario';
  if (!selected) return null; // Oculto: estás viendo la lista de opciones (equipos/sedes/jornadas) sin elegir ninguna
  if (view === 'jornada')     return `Compartir calendario de la ${jornadaLabel(selected)}`;
  if (view === 'equipo')      return `Compartir calendario de ${selected}`;
  if (view === 'sede')        return `Compartir calendario de ${selected}`;
  if (view === 'grupo')       return `Compartir calendario de ${selected}`;
  if (view === 'conferencia') return `Compartir calendario de ${selected}`;
  return null;
}

const ALL_VIEWS   = ['completo', 'jornada', 'equipo', 'sede', 'grupo', 'conferencia'];
const VIEW_LABELS = { completo: 'Calendario completo', jornada: 'Jornada', equipo: 'Equipo', sede: 'Sede', grupo: 'Grupo', conferencia: 'Conferencia' };

export default function CalendarViewer({
  matches: matchesProp,
  title,
  shareText,
  // Encabezado para las imágenes que salen de aquí —una jornada, la temporada de un
  // equipo, el ranking—, el mismo que el de la imagen de la tabla: { league, tournament,
  // year, context, leagueLogo }. Cada página que usa el visor lo arma con lo que sabe de
  // su contexto (liga / torneo / categoría · rama). `title` queda como respaldo si no se
  // pasa `tournament`.
  shareHeader = {},
  emptyTitle = 'Calendario sin publicar',
  emptyText = 'Todavía no hay partidos programados.',
  // Lo que va abajo del último partido, en la pestaña Calendario: el bracket
  // de los playoffs en la página del torneo. `footerJumpLabel` pone arriba un
  // botón que baja hasta él, porque con 141 partidos el final queda lejos.
  footer = null,
  footerJumpLabel = null,
  // { onOpen, contenido }: la pestaña Posiciones, que solo existe en un torneo
  // con equipos inscritos. Va aquí, entre las demás, para que la pantalla tenga
  // una sola barra: eran dos, una encima de la otra, y las dos decían "Calendario".
  posiciones = null,
  // CalendarPage ya dice la categoría en su encabezado: sería decirla dos veces.
  mostrarTitulo = true,
}) {
  const footerRef = useRef(null);
  // Segunda barrera contra partidos duplicados (además de la que ya se
  // agregó en el backend): si por cualquier motivo llegan dos objetos de
  // partido con el mismo id -por ejemplo, datos viejos en caché, u otro
  // endpoint que no tenga todavía el fix-, nos quedamos solo con el
  // primero. Así el calendario nunca muestra un mismo partido dos veces,
  // sin importar de dónde vino el duplicado.
  //
  // Los de fecha por definir van al final de su jornada (ordenarCalendario);
  // con todas las fechas capturadas, la lista queda como llegó.
  const seenMatchIds = new Set();
  const matches = ordenarCalendario(matchesProp.filter((m) => {
    if (seenMatchIds.has(m.id)) return false;
    seenMatchIds.add(m.id);
    return true;
  }));

  const [searchParams, setSearchParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();

  // La vista y la selección se inicializan desde la URL, para que un link
  // compartido abra directamente en el mismo filtro que tenía quien lo compartió.
  const initialView = ALL_VIEWS.includes(searchParams.get('view')) ? searchParams.get('view') : 'completo';
  const initialSel  = searchParams.get('sel') || null;
  const initialSubJornada = searchParams.get('jornada') || null;

  const [copied, setCopied]     = useState(false);
  const [view, setView]         = useState(initialView);
  const [selected, setSelected] = useState(initialSel);
  // Sub-filtro de jornada dentro de "Ver por grupo" — permite compartir el
  // link de una sola jornada de un solo grupo (ej. Jornada 1 de 14 Grandes).
  const [subJornada, setSubJornada] = useState(initialSubJornada);
  const [now, setNow]           = useState(Date.now());
  // `?tab=ranking` abre directo en el ranking: es a donde lleva el aviso de
  // "cerró la jornada" de Mis notificaciones.
  const [tab, setTab]           = useState(searchParams.get('tab') === 'ranking' ? 'ranking' : 'calendario');

  useEffect(() => {
    const interval = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(interval);
  }, []);

  // Mantiene la URL sincronizada con el filtro activo (vista + selección +
  // sub-jornada + pestaña), así el link que se comparte siempre refleja lo que
  // se ve. Solo toca SUS parámetros: los del padre (la `rama` que preselecciona
  // TournamentPage) se quedan, o el link compartido perdería la rama.
  useEffect(() => {
    setSearchParams((prev) => {
      const params = new URLSearchParams(prev);
      for (const k of ['view', 'sel', 'jornada', 'tab']) params.delete(k);
      if (view !== 'completo') params.set('view', view);
      if (selected) params.set('sel', selected);
      if (view === 'grupo' && selected && subJornada) params.set('jornada', subJornada);
      if (tab === 'ranking') params.set('tab', 'ranking');
      return params;
    }, { replace: true, state: location.state });
  }, [view, selected, subJornada, tab]); // eslint-disable-line react-hooks/exhaustive-deps

  // Regresar al calendario lleva a la tarjeta del partido del que se viene: con 145
  // partidos, regresar a la Jornada 0 era perder el lugar. El dato vive en el
  // historial: lo deja recordarPartido en esta entrada, o el link de la página del
  // partido en la nueva. Por eso un calendario abierto de nuevo no se mueve de arriba.
  useEffect(() => {
    if (location.state?.partido) llevarAlPartido(location.state.partido);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  function changeView(v) { setView(v); setSelected(null); setSubJornada(null); setCopied(false); }

  function selectFilter(value) { setSelected(value); setSubJornada(null); setCopied(false); }

  function clearSelection() { setSelected(null); setSubJornada(null); setCopied(false); }

  function abrirPosiciones() { setTab('posiciones'); posiciones.onOpen(); }

  // Va en la entrada del calendario, antes de que el link abra el partido: así el
  // botón de atrás del navegador cae aquí sabiendo de dónde se fue.
  function recordarPartido(id) {
    navigate(`${location.pathname}${location.search}`, { replace: true, state: { partido: id } });
  }

  // Usa la misma ventanita nativa de compartir (WhatsApp, Mensajes, etc.)
  // que ya usa el botón de compartir partido, en vez de solo copiar el link.
  async function handleShareCalendar(shareLabel) {
    const result = await shareLink(
      window.location.href,
      shareLabel,
      `Mira el calendario de ${shareText || title} en CFBAMX`
    );
    if (result === 'copied') {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  }

  // El primer partido pendiente marca la "hora próxima". Todos los partidos
  // que siguen en "scheduled" y arrancan exactamente a esa misma hora
  // comparten el estado "Próximo" — no solo el primero de la lista. Uno con
  // fecha por definir nunca es "Próximo": no se sabe cuándo es.
  const nextMatch = partidoProximo(matches, now);
  const nextMatchTime = nextMatch ? new Date(nextMatch.match_date).getTime() : null;
  const nextMatchIds = new Set(
    nextMatchTime === null
      ? []
      : matches
          .filter(m => getMatchStatus(m) === 'scheduled'
            && new Date(m.match_date).getTime() === nextMatchTime)
          .map(m => m.id)
  );

  let filteredMatches = matches;
  if (view === 'jornada' && selected) filteredMatches = matches.filter((m) => m.week_label === selected);
  else if (view === 'equipo' && selected) filteredMatches = matches.filter((m) => m.home_team === selected || m.away_team === selected);
  else if (view === 'sede'   && selected) filteredMatches = matches.filter((m) => String(m.venue_id) === selected);
  else if (view === 'grupo'  && selected) {
    filteredMatches = matches.filter((m) => String(m.group_id) === selected || String(m.group_id_2) === selected);
    if (subJornada) filteredMatches = filteredMatches.filter((m) => m.week_label === subJornada);
  }
  else if (view === 'conferencia' && selected) filteredMatches = matches.filter((m) => matchInConference(m, selected));

  const jornadas     = getJornadas(matches);
  const equipos       = getEquipos(matches);
  const sedes         = getSedes(matches);
  const grupos        = getGrupos(matches);
  const conferencias  = getConferencias(matches);

  // Jornadas que existen DENTRO del grupo seleccionado (no todas las de la
  // categoría), para que el sub-filtro solo muestre opciones que apliquen.
  const matchesInSelectedGroup = view === 'grupo' && selected
    ? matches.filter((m) => String(m.group_id) === selected || String(m.group_id_2) === selected)
    : [];
  const jornadasInGroup = getJornadas(matchesInSelectedGroup);

  // "Grupo" y "Conferencia" solo se muestran si esta selección de verdad
  // los usa — para no ensuciar el calendario de ligas que no los necesitan.
  let VIEWS = ALL_VIEWS;
  if (grupos.length === 0) VIEWS = VIEWS.filter((v) => v !== 'grupo');
  if (conferencias.length === 0) VIEWS = VIEWS.filter((v) => v !== 'conferencia');

  // Para "sede"/"grupo"/"conferencia" lo seleccionado en la URL es el id;
  // buscamos su nombre real para mostrarlo en los títulos y en compartir.
  const selectedSedeName = view === 'sede' && selected
    ? (sedes.find((s) => String(s.id) === selected)?.name || null)
    : null;
  const selectedGrupoName = view === 'grupo' && selected
    ? (grupos.find((g) => String(g.id) === selected)?.name || null)
    : null;
  const selectedConferenciaName = view === 'conferencia' && selected
    ? (conferencias.find((c) => String(c.id) === selected)?.name || null)
    : null;
  const shareSelected = view === 'sede' ? selectedSedeName : view === 'grupo' ? selectedGrupoName : view === 'conferencia' ? selectedConferenciaName : selected;
  const subJornadaLabel = subJornada ? jornadaLabel(subJornada) : null;
  const shareLabel = view === 'grupo' && selected && subJornadaLabel
    ? `Compartir calendario de ${shareSelected} — ${subJornadaLabel}`
    : getShareLabel(view, shareSelected);

  // "Ir a lo próximo": la lista abre en la Jornada 0 aunque la temporada vaya en los
  // playoffs. Solo hay lista con "Calendario completo" o algo elegido, y si lo que
  // sigue está en la primera fila, el botón no llevaría a ningún lado.
  const enLista = view === 'completo' || selected ? filteredMatches : [];
  const siguiente = partidoSiguiente(enLista, now);
  const hayQueBajar = siguiente && enLista.indexOf(siguiente) >= 2;

  return (
    <div>
      <div className="tab-bar calendar-tabs">
        <button className={`tab-btn ${tab === 'calendario' ? 'active' : ''}`} onClick={() => setTab('calendario')}>Calendario</button>
        {posiciones && (
          <button className={`tab-btn ${tab === 'posiciones' ? 'active' : ''}`} onClick={abrirPosiciones}>Posiciones</button>
        )}
        <button className={`tab-btn ${tab === 'ranking'    ? 'active' : ''}`} onClick={() => setTab('ranking')}>Ranking de predicciones</button>
        <button className={`tab-btn ${tab === 'quiniela'   ? 'active' : ''}`} onClick={() => setTab('quiniela')}>Quiniela entre amigos</button>
      </div>

      {tab === 'calendario' && (
      <>
      <div className="calendar-header">
        <div>
          {mostrarTitulo && <h2>{title}</h2>}
          <span className="calendar-count">{partidos(matches.length)}</span>
        </div>
        <div className="calendar-actions">
          {hayQueBajar && (
            <button type="button" className="btn btn-flag btn-sm" onClick={() => llevarAlPartido(siguiente.id)}>
              {getMatchStatus(siguiente, now) === 'live' ? 'Ir al partido en vivo' : 'Ir a lo próximo'}
            </button>
          )}
          {footer && footerJumpLabel && (
            <button
              type="button"
              className="btn btn-outline btn-sm"
              onClick={() => llevarA(footerRef.current, 'start')}
            >
              {footerJumpLabel}
            </button>
          )}
          {shareLabel && (
            <button className="btn btn-outline btn-sm" onClick={() => handleShareCalendar(shareLabel)}>
              {copied ? '✓ Link copiado' : shareLabel}
            </button>
          )}
        </div>
      </div>

      <div className="calendar-view-bar">
        <span className="calendar-view-label">Ver por</span>
        <div className="calendar-view-options" role="group" aria-label="Ver por">
          {VIEWS.map((v) => (
            <button key={v} className={`calendar-view-btn${view === v ? ' active' : ''}`} onClick={() => changeView(v)}>
              {VIEW_LABELS[v]}
            </button>
          ))}
        </div>
      </div>

      {matches.length === 0 ? (
        <div className="empty-state">
          <h3>{emptyTitle}</h3>
          <p>{emptyText}</p>
        </div>
      ) : (
        <>
          {view === 'completo' && <MatchGrid matches={matches} nextMatchIds={nextMatchIds} onAbrir={recordarPartido} />}

          {/* A diferencia de las otras vistas, los recuadros de jornada se
              quedan arriba al abrir una: así se brinca de la 3 a la 4 sin
              regresar, que es como se recorre un calendario semana a semana.
              Por eso aquí no hay "← Todas las jornadas". */}
          {view === 'jornada' && (
            <div className={`filter-grid${jornadas.length > 0 ? ' filter-grid--jornadas' : ''}`}>
              {jornadas.length === 0
                ? <div className="empty-state"><p>Ningún partido tiene jornada asignada.</p></div>
                : jornadas.map((j) => {
                    const count = matches.filter((m) => m.week_label === j.key).length;
                    const isActive = selected === j.key;
                    return (
                      <button
                        key={j.key}
                        className={`filter-card${isActive ? ' active' : ''}`}
                        aria-pressed={isActive}
                        aria-label={`${j.label}, ${partidos(count)}`}
                        onClick={() => selectFilter(j.key)}
                      >
                        {/* Una jornada con nombre (SCRIMMAGE, SEMIFINAL, FINAL)
                            no tiene número que poner en grande: el nombre
                            toma su lugar, una sola vez. */}
                        {/^\d+$/.test(j.key)
                          ? <div className="filter-card-num">{j.key}</div>
                          : <div className="filter-card-num filter-card-num--name">{j.label}</div>}
                        <div className="filter-card-count">{partidos(count)}</div>
                      </button>
                    );
                  })}
            </div>
          )}
          {view === 'jornada' && selected && (
            <>
              <div className="filter-selected-head">
                <h3 className="filter-selected-title">{jornadaLabel(selected)}</h3>
                {filteredMatches.length > 0 && (
                  <CalendarImageButton
                    key={selected}
                    title="Imagen de la jornada"
                    subject={jornadaLabel(selected)}
                    tournament={shareHeader.tournament || title}
                    generate={(format, date) => generateWeekCard(selected, filteredMatches, format, { header: shareHeader, date })}
                  />
                )}
              </div>
              <MatchGrid matches={filteredMatches} nextMatchIds={nextMatchIds} onAbrir={recordarPartido} />
            </>
          )}

          {view === 'equipo' && !selected && (
            <div className={`filter-grid${equipos.length > 0 ? ' filter-grid--equipos' : ''}`}>
              {equipos.length === 0
                ? <div className="empty-state"><p>No hay equipos en este calendario.</p></div>
                : equipos.map((eq) => (
                    <TeamStrip key={eq.name} name={eq.name} logo={eq.logo} color={eq.color} onClick={() => selectFilter(eq.name)}>
                      <div className="filter-card-count">
                        {partidos(matches.filter((m) => m.home_team === eq.name || m.away_team === eq.name).length)}
                      </div>
                    </TeamStrip>
                  ))}
            </div>
          )}
          {view === 'equipo' && selected && (
            <>
              <button className="filter-back" onClick={clearSelection}>← Todos los equipos</button>
              <div className="filter-selected-head">
                <h3 className="filter-selected-title">{selected}</h3>
                {filteredMatches.length > 0 && (
                  <CalendarImageButton
                    key={selected}
                    title="Imagen de la temporada"
                    subject={`Temporada de ${selected}`}
                    tournament={shareHeader.tournament || title}
                    generate={(format, date) => generateSeasonCard(
                      equipos.find((e) => e.name === selected), filteredMatches, format, { header: shareHeader, equipos, date },
                    )}
                  />
                )}
              </div>
              <MatchGrid matches={filteredMatches} nextMatchIds={nextMatchIds} onAbrir={recordarPartido} byJornada={false} />
            </>
          )}

          {view === 'sede' && !selected && (
            <div className="filter-grid">
              {sedes.length === 0
                ? <div className="empty-state"><p>Ningún partido tiene una sede registrada asignada todavía.</p></div>
                : sedes.map((sede) => {
                    const count = matches.filter((m) => m.venue_id === sede.id).length;
                    return (
                      <button key={sede.id} className="filter-card" onClick={() => selectFilter(String(sede.id))}>
                        <div className="filter-card-label"><IconoMapa />{sede.name}</div>
                        <div className="filter-card-count">{partidos(count)}</div>
                      </button>
                    );
                  })}
            </div>
          )}
          {view === 'sede' && selected && (
            <>
              <button className="filter-back" onClick={clearSelection}>← Todas las sedes</button>
              <h3 className="filter-selected-title"><IconoMapa />{selectedSedeName}</h3>
              <MatchGrid matches={filteredMatches} nextMatchIds={nextMatchIds} onAbrir={recordarPartido} />
            </>
          )}

          {view === 'grupo' && !selected && (
            <div className="filter-grid">
              {grupos.length === 0
                ? <div className="empty-state"><p>Ningún partido tiene un grupo asignado todavía.</p></div>
                : grupos.map((grupo) => {
                    const count = matches.filter((m) => m.group_id === grupo.id || m.group_id_2 === grupo.id).length;
                    return (
                      <button key={grupo.id} className="filter-card" onClick={() => selectFilter(String(grupo.id))}>
                        <div className="filter-card-label">{grupo.name}</div>
                        <div className="filter-card-count">{partidos(count)}</div>
                      </button>
                    );
                  })}
            </div>
          )}
          {view === 'grupo' && selected && (
            <>
              <button className="filter-back" onClick={clearSelection}>← Todos los grupos</button>
              <h3 className="filter-selected-title">{selectedGrupoName}</h3>

              {jornadasInGroup.length > 0 && (
                <div className="field" style={{ marginBottom: 20 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <span style={{ color: 'var(--ink-dim)', fontSize: 14, whiteSpace: 'nowrap' }}>Acotar por jornada:</span>
                    <select value={subJornada || ''} onChange={(e) => setSubJornada(e.target.value || null)} style={{ width: 160 }}>
                      <option value="">Todas las jornadas</option>
                      {jornadasInGroup.map((j) => (
                        <option key={j.key} value={j.key}>{j.label}</option>
                      ))}
                    </select>
                  </div>
                </div>
              )}

              <MatchGrid matches={filteredMatches} nextMatchIds={nextMatchIds} onAbrir={recordarPartido} />
            </>
          )}

          {view === 'conferencia' && !selected && (
            <div className="filter-grid">
              {conferencias.length === 0
                ? <div className="empty-state"><p>Ningún partido tiene una conferencia asignada todavía.</p></div>
                : conferencias.map((conf) => {
                    const count = matches.filter((m) => matchInConference(m, conf.id)).length;
                    return (
                      <button key={conf.id} className="filter-card" onClick={() => selectFilter(String(conf.id))}>
                        <div className="filter-card-label">{conf.name}</div>
                        <div className="filter-card-count">{partidos(count)}</div>
                      </button>
                    );
                  })}
            </div>
          )}
          {view === 'conferencia' && selected && (
            <>
              <button className="filter-back" onClick={clearSelection}>← Todas las conferencias</button>
              <h3 className="filter-selected-title">{selectedConferenciaName}</h3>
              <MatchGrid matches={filteredMatches} nextMatchIds={nextMatchIds} onAbrir={recordarPartido} />
            </>
          )}
        </>
      )}

      {footer && <div ref={footerRef} className="calendar-footer">{footer}</div>}
      </>
      )}

      {tab === 'posiciones' && posiciones?.contenido}

      {tab === 'ranking' && (
        <CalendarRanking
          matchIds={matches.map((m) => m.id)}
          header={{ title, ...shareHeader }}
        />
      )}

      {tab === 'quiniela' && (
        <PoolRanking
          matchIds={matches.map((m) => m.id)}
          header={{ title, ...shareHeader }}
        />
      )}
    </div>
  );
}

// Con más de una jornada en la lista, cada tramo lleva su encabezado, que se
// queda pegado bajo la barra de arriba mientras se desliza por sus partidos.
// Una sola jornada (o ninguna capturada) se pinta como antes: el encabezado
// no diría nada que la pantalla no diga ya. La vista "Equipo" lo apaga —
// ahí hay un partido por jornada y cada tarjeta ya dice la suya.
function MatchGrid({ matches, nextMatchIds, onAbrir, byJornada = true }) {
  if (matches.length === 0) return <div className="empty-state"><p>No hay partidos en esta selección.</p></div>;
  const groups = byJornada ? groupByJornada(matches) : [];
  if (groups.length < 2) {
    return (
      <div className="match-grid">
        {matches.map((m) => <MatchCard key={m.id} match={m} isNext={!!nextMatchIds?.has(m.id)} onAbrir={onAbrir} />)}
      </div>
    );
  }
  return (
    <div className="jornada-list">
      {groups.map((g) => (
        <section key={g.key} className="jornada-section">
          <header className="jornada-head">
            <h3 className="jornada-head-title">{g.label}</h3>
            <span className="jornada-head-meta">
              <span>{jornadaDateRange(g.matches)}</span>
              <span>{partidos(g.matches.length)}</span>
            </span>
          </header>
          <div className="match-grid">
            {g.matches.map((m) => <MatchCard key={m.id} match={m} isNext={!!nextMatchIds?.has(m.id)} onAbrir={onAbrir} />)}
          </div>
        </section>
      ))}
    </div>
  );
}
