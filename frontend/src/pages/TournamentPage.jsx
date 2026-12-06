import { useEffect, useState } from 'react';
import { useLocation, useParams, useSearchParams, Link } from 'react-router-dom';
import { api } from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';
import CalendarHead from '../components/CalendarHead.jsx';
import PreviewBanner from '../components/PreviewBanner.jsx';
import TeamStrip from '../components/TeamStrip.jsx';
import TeamInfoPanel from '../components/TeamInfoPanel.jsx';
import Loading from '../components/Loading.jsx';
import CalendarViewer from '../components/CalendarViewer.jsx';
import StandingsView from '../components/StandingsView.jsx';
import BracketView from '../components/BracketView.jsx';
import { equiposEnOrden } from '../utils/leagueDisplay.js';
import { imagenAjustada } from '../utils/imagenes.js';

// Pantalla pública de un Torneo específico. Misma idea visual que
// LeaguePage.jsx (portada, header, sección de contenido), pero solo con
// "Calendarios" (sin pestaña de Sedes, decidido a propósito) y, abajo, los
// equipos que jugaron el torneo (clicables, igual que en la Liga).
//
// La navegación a Categoría/Rama es "inteligente": si no hay nada que
// elegir en un nivel, se salta ese paso y la info queda como texto, no
// como clic. Ver comentarios junto a `mode` más abajo.
//
// El torneo, la tabla y el bracket se piden con la sesión, si la hay: de una
// liga sin publicar, solo los ve quien la administra, y el torneo trae
// `preview: true` para el aviso (README, "La vista previa de una liga sin
// publicar").
export default function TournamentPage() {
  const { tournamentId } = useParams();
  const { token } = useAuth();
  const [data, setData]   = useState(null);
  const [error, setError] = useState('');

  // La rama puede venir en el link (`?rama=`): así llegan los avisos de "Mis
  // notificaciones" al ranking o a la jornada de ESA rama, sin pasar por los
  // pasos de elegir categoría y rama. Se queda en la URL mientras esté elegida,
  // para que el link que se comparte la conserve.
  const [searchParams, setSearchParams] = useSearchParams();
  const location = useLocation();
  const ramaDelLink = Number(searchParams.get('rama')) || null;

  const [selectedCategoryId, setSelectedCategoryId] = useState(null);
  const [selectedBranchId,   setSelectedBranchId]   = useState(ramaDelLink);
  const [selectedTeam,       setSelectedTeam]       = useState(null);
  const [copied, setCopied] = useState(false);

  // La tabla ya pedida. Se trae solo cuando alguien abre la pestaña Posiciones (y
  // se guarda por rama, para no volver a pedirla al ir y venir entre pestañas).
  const [standings, setStandings] = useState({});
  const [standingsError, setStandingsError] = useState('');
  // Los brackets de playoffs, por rama, igual que la tabla: se piden una vez y
  // se guardan para ir y venir entre pestañas sin volver a pedirlos.
  const [brackets, setBrackets] = useState({});

  // La sesión va en la petición y no en las dependencias: entrar para votar
  // desde una tarjeta del calendario no debe recargar el torneo, que te sacaría
  // de la jornada que estabas viendo. Quien administra una liga sin publicar ya
  // llega con sesión: viene de su panel.
  useEffect(() => {
    let vigente = true;
    setData(null); setError('');
    setSelectedCategoryId(null); setSelectedBranchId(ramaDelLink); setSelectedTeam(null);
    setStandings({}); setStandingsError(''); setBrackets({});
    api.getTournamentPublic(tournamentId, token)
      .then((d) => { if (vigente) setData(d); })
      .catch((e) => { if (vigente) setError(e.message); });
    return () => { vigente = false; };
  }, [tournamentId]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    setSearchParams((prev) => {
      const params = new URLSearchParams(prev);
      if (selectedBranchId) params.set('rama', String(selectedBranchId));
      else params.delete('rama');
      return params;
    }, { replace: true, state: location.state }); // ahí va a qué partido se regresa
  }, [selectedBranchId]); // eslint-disable-line react-hooks/exhaustive-deps

  function copyLink() {
    navigator.clipboard.writeText(window.location.href).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  }

  if (error) {
    return (
      <div className="container">
        <div className="empty-state">
          <h3>No encontramos este torneo</h3>
          <p>{error}</p>
          <Link to="/" className="btn btn-outline" style={{ marginTop: 16 }}>Volver al inicio</Link>
        </div>
      </div>
    );
  }

  if (!data) return <div className="container"><Loading /></div>;

  const { tournament, matches, teams } = data;

  // --- Navegación inteligente: categorías y ramas que de verdad tienen
  // partidos publicados en este torneo (no todas las que existan en la BD).
  const categories = [];
  const seenCat = new Set();
  for (const m of matches) {
    if (!seenCat.has(m.category_id)) {
      seenCat.add(m.category_id);
      categories.push({ id: m.category_id, name: m.category_name });
    }
  }
  const branchesAll = [];
  const seenBranch = new Set();
  for (const m of matches) {
    if (m.branch_id && !seenBranch.has(m.branch_id)) {
      seenBranch.add(m.branch_id);
      branchesAll.push({ id: m.branch_id, name: m.branch_name, category_id: m.category_id });
    }
  }

  // La rama del link (`?rama=`) que no es de este torneo se ignora; una que
  // sí, deja elegida también su categoría, para saltarse los dos pasos.
  const branchId   = branchesAll.some((b) => b.id === selectedBranchId) ? selectedBranchId : null;
  const categoryId = selectedCategoryId ?? branchesAll.find((b) => b.id === branchId)?.category_id ?? null;

  // `mode` decide qué se pinta: elegir categoría, elegir rama, o ya ir
  // directo al calendario. `infoLabel` es la categoría/rama como texto
  // informativo (se muestra siempre que se conozca, aunque se haya
  // saltado el paso de elegirla).
  let mode = 'calendar';
  let options = [];
  let matchesToShow = matches;
  let infoLabel = '';
  // La rama que se está viendo. Es la que necesita la tabla de posiciones,
  // que siempre pertenece a UNA rama (ver utils/branchStandings.js).
  let activeBranchId = null;

  if (branchesAll.length <= 1) {
    // Un solo calendario en TODO el torneo: directo, sin pasos.
    const only = branchesAll[0];
    activeBranchId = only?.id || null;
    infoLabel = only ? `${categories.find((c) => c.id === only.category_id)?.name} · ${only.name}` : (categories[0]?.name || '');
  } else if (categories.length === 1) {
    // Una sola categoría: la categoría es info, se elige rama directo.
    infoLabel = categories[0].name;
    if (!branchId) {
      mode = 'pick-branch';
      options = branchesAll;
    } else {
      matchesToShow = matches.filter((m) => m.branch_id === branchId);
      activeBranchId = branchId;
      const b = branchesAll.find((x) => x.id === branchId);
      infoLabel = `${categories[0].name} · ${b?.name || ''}`;
    }
  } else if (!categoryId) {
    mode = 'pick-category';
    options = categories;
  } else {
    const branchesHere = branchesAll.filter((b) => b.category_id === categoryId);
    const cat = categories.find((c) => c.id === categoryId);
    if (branchesHere.length <= 1) {
      matchesToShow = matches.filter((m) => m.category_id === categoryId);
      activeBranchId = branchesHere[0]?.id || null;
      infoLabel = branchesHere[0] ? `${cat.name} · ${branchesHere[0].name}` : cat.name;
    } else if (!branchId) {
      mode = 'pick-branch';
      options = branchesHere;
      infoLabel = cat.name;
    } else {
      matchesToShow = matches.filter((m) => m.branch_id === branchId);
      activeBranchId = branchId;
      const b = branchesHere.find((x) => x.id === branchId);
      infoLabel = `${cat.name} · ${b?.name || ''}`;
    }
  }

  // El bracket va al final del calendario (README, "El bracket de los
  // playoffs"), y solo se pide en una rama que declaró quién clasifica y
  // tiene fases de eliminación directa: a las demás no les cuesta nada.
  const shareHeader = {
    league: tournament.league_name,
    tournament: tournament.name,
    year: tournament.year,
    context: infoLabel || null,
    leagueLogo: tournament.league_logo_url || null,
  };
  const activeBranch = (data.branches || []).find((b) => b.id === activeBranchId);
  const bracketData = activeBranchId ? brackets[activeBranchId] : undefined;
  const bracketFooter = activeBranch?.has_playoffs ? (
    <BracketSection
      key={activeBranchId}
      branchId={activeBranchId}
      data={bracketData}
      onData={(d) => setBrackets((prev) => ({ ...prev, [activeBranchId]: d }))}
      shareImage={shareHeader}
    />
  ) : null;

  function openStandings(branchId) {
    if (!branchId || standings[branchId]) return;
    setStandingsError('');
    api.getBranchStandings(branchId, token)
      .then((d) => setStandings((prev) => ({ ...prev, [branchId]: d })))
      .catch((e) => setStandingsError(e.message));
  }

  function goBack() {
    if (categories.length === 1) {
      setSelectedBranchId(null);
    } else if (branchId && branchesAll.filter((b) => b.category_id === categoryId).length > 1) {
      // Vuelve a las ramas de ESA categoría, aunque haya llegado por el link.
      setSelectedCategoryId(categoryId);
      setSelectedBranchId(null);
    } else {
      setSelectedCategoryId(null);
      setSelectedBranchId(null);
    }
  }

  return (
    <div className="container">
      <div className="crumb">
        <Link to="/">Inicio</Link>
        {tournament.league_slug && <> / <Link to={`/ligas/${tournament.league_slug}`}>{tournament.league_name}</Link></>}
        {' / '}{tournament.name}
      </div>

      {data.preview === true && <PreviewBanner />}

      <div className="league-header-panel">
        <Portada key={tournament.logo_url || 'sin-portada'} url={tournament.logo_url} nombre={tournament.name} />

        <CalendarHead
          titulo={tournament.name}
          detalle={[tournament.league_name, tournament.year].filter(Boolean).join(' ')}
          logo={tournament.league_logo_url}
        >
          {/* Con el calendario abierto ya está "Compartir calendario", que lleva
              este mismo link más el filtro que se esté viendo. */}
          {mode !== 'calendar' && (
            <button className="btn btn-outline btn-sm" onClick={copyLink}>
              {copied ? '✓ Link copiado' : 'Compartir este torneo'}
            </button>
          )}
        </CalendarHead>

        <div className="league-header-panel-body league-header-panel-body--content">
          {mode !== 'calendar' && (
            <div className="section-head">
              <h2>Calendarios</h2>
            </div>
          )}

          {mode === 'pick-category' && (
            <div className="category-grid">
              {options.map((c) => (
                <button key={c.id} className="category-card" onClick={() => setSelectedCategoryId(c.id)}>
                  <div className="category-card-name">{c.name}</div>
                  <div className="category-card-arrow">→</div>
                </button>
              ))}
            </div>
          )}

          {mode === 'pick-branch' && (
            <>
              {categories.length > 1 && (
                <button className="filter-back" onClick={() => { setSelectedCategoryId(null); setSelectedBranchId(null); }}>
                  ← Todas las categorías
                </button>
              )}
              {infoLabel && <div className="filter-selected-title">{infoLabel}</div>}
              <div className="category-grid">
                {options.map((b) => (
                  <button key={b.id} className="category-card" onClick={() => setSelectedBranchId(b.id)}>
                    <div className="category-card-name">{b.name}</div>
                    <div className="category-card-arrow">→</div>
                  </button>
                ))}
              </div>
            </>
          )}

          {mode === 'calendar' && (
            <>
              {branchesAll.length > 1 && (
                <button className="filter-back" onClick={goBack}>← Volver</button>
              )}

              {/* La pestaña de posiciones solo existe si la rama tiene equipos
                  inscritos: sin inscripción no hay a quién ordenar. Las ramas
                  vienen ya filtradas así desde el backend. */}
              <CalendarViewer
                matches={matchesToShow}
                title={infoLabel || tournament.name}
                shareText={tournament.name}
                rankingHeader={shareHeader}
                emptyTitle="Calendario sin publicar"
                emptyText="Este torneo aún no tiene partidos programados."
                footer={bracketFooter}
                footerJumpLabel={bracketData?.brackets?.length ? 'Ver bracket' : null}
                posiciones={activeBranchId && (data.branches || []).some((b) => b.id === activeBranchId) ? {
                  onOpen: () => openStandings(activeBranchId),
                  contenido: standingsError ? (
                    <div className="empty-state">
                      <h3>No pudimos cargar la tabla</h3>
                      <p>{standingsError}</p>
                    </div>
                  ) : standings[activeBranchId] ? (
                    <StandingsView
                      data={standings[activeBranchId]}
                      emptyText="Esta rama todavía no tiene tabla de posiciones publicada."
                      shareImage={shareHeader}
                    />
                  ) : (
                    <Loading />
                  ),
                } : null}
              />
            </>
          )}

          {/* Cada equipo en la franja del filtro "Equipo", igual que en la página
              de su liga (README, "La página de una liga"): las tarjetas verdes eran
              de otra app sobre el panel nuevo. */}
          {mode !== 'calendar' && (
            <>
              <div className="section-head">
                <h2>Equipos</h2>
                <span className="count">{teams.length}</span>
              </div>
              {teams.length === 0 ? (
                <p className="lp-vacio">Todavía no hay equipos conectados a los partidos de este torneo.</p>
              ) : (
                <div className="filter-grid filter-grid--equipos tp-equipos">
                  {equiposEnOrden(teams).map((team) => (
                    <TeamStrip
                      key={team.id}
                      name={team.name}
                      logo={team.logo_url}
                      verified={team.is_verified}
                      onClick={() => setSelectedTeam(team)}
                    />
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {selectedTeam && (
        <TeamInfoPanel team={selectedTeam} leagueId={tournament.league_id} onClose={() => setSelectedTeam(null)} />
      )}
    </div>
  );
}

// La portada de un torneo sigue la regla de la de una liga (README, "La página
// de una liga" → "La portada no se recorta"): entera, sin estirar y con su
// propia proporción, con lo que sobra a los lados lleno de ella misma
// difuminada. Antes ocupaba el ancho entero del panel a su altura natural, y en
// una computadora el nombre del torneo empezaba a 822 px. Con el link roto no
// queda nada: el encabezado del calendario se sostiene solo.
function Portada({ url, nombre }) {
  const [proporcion, setProporcion] = useState(null);
  const [rota, setRota] = useState(false);
  if (!url || rota) return null;
  return (
    <div
      className="lp-hero-portada"
      style={{ '--portada': `url("${imagenAjustada(url, 64)}")`, ...(proporcion ? { '--proporcion': proporcion } : {}) }}
    >
      <img
        src={imagenAjustada(url, 1280)}
        alt={`Portada de ${nombre}`}
        onLoad={(e) => setProporcion(e.currentTarget.naturalWidth / e.currentTarget.naturalHeight)}
        onError={() => setRota(true)}
      />
    </div>
  );
}

// Pide los brackets de una rama la primera vez que se ve su calendario, y
// pinta uno por conferencia. El backend solo manda los que ya se publican
// (su conferencia terminó la temporada regular o empezó sus playoffs); sin
// ninguno, no pinta nada. Si la petición falla, el calendario se queda como
// estaba: el bracket es un extra al final.
function BracketSection({ branchId, data, onData, shareImage }) {
  const { token } = useAuth();
  useEffect(() => {
    if (!branchId || data !== undefined) return undefined;
    let vigente = true;
    api.getBranchBracket(branchId, token)
      .then((d) => { if (vigente) onData(d); })
      .catch(() => { if (vigente) onData({ brackets: [] }); });
    return () => { vigente = false; };
  }, [branchId, data]); // eslint-disable-line react-hooks/exhaustive-deps

  const lista = data?.brackets || [];
  if (!lista.length) return null;
  return lista.map((b) => <BracketView key={b.key} bracket={b} shareImage={shareImage} />);
}
