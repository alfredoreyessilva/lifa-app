import { useMemo } from 'react';
import {
  Band, FilterScoreboard, Identity, NoResults, RowMenu, SearchBox, SectionError, SectionLoading, Status,
  TableFooter, useSectionFilter, useTableView,
} from '../admin/AdminKit.jsx';
import { countFilters, matchesSearch } from '../../utils/adminPanel.js';
import { TEAM_FILTERS, teamAdministration, teamBranches } from '../../utils/leaguePanel.js';
import { puede } from '../../utils/permisos.js';
import LeagueTeamInvites from './LeagueTeamInvites.jsx';
import { LeagueEyebrow } from './LeagueWorkspace.jsx';

// Los equipos de la liga (`league_teams`): los mismos que ve el público en la
// página de la liga. Inscribirlos en una rama se hace dentro de la rama.
//
// Uno nuevo se crea aquí y nace siendo de la liga; uno que ya existe se invita y
// entra cuando acepta (README, "Un equipo vive en varias ligas").
export default function LeagueTeamsSection({ league, tree, error, setModal, token, refresh }) {
  const [filter, setFilter] = useSectionFilter(TEAM_FILTERS, 'todos');

  const rows = useMemo(() => {
    const ramas = teamBranches(tree);
    return (tree?.teams ?? []).map((tm) => {
      const suyas = ramas.get(tm.id) ?? [];
      // "COLEGIAL UNIVERSITARIO Varonil", como lo dice la página de un partido: dos
      // categorías pueden tener cada una su "Varonil".
      return { ...tm, branchCount: suyas.length, branchNames: suyas.map(({ c, b }) => `${c.name} ${b.name}`) };
    });
  }, [tree]);

  const active = TEAM_FILTERS.find((f) => f.key === filter);
  const view = useTableView((query) => rows
    .filter(active.test)
    .filter((tm) => matchesSearch(query, [tm.name, tm.institution, tm.city, tm.location])), filter);
  const canHandOver = puede(league, 'entregar_equipos');
  const canInvite = puede(league, 'participacion');

  return (
    <>
      <Band
        title="Equipos"
        eyebrow={<LeagueEyebrow league={league} />}
        actions={(
          <>
            {canInvite && (
              <button type="button" className="btn btn-ws btn-sm" onClick={() => setModal({ type: 'invite-existing-team' })}>
                Invitar equipo
              </button>
            )}
            <button type="button" className="btn btn-flag btn-sm" onClick={() => setModal({ type: 'add-team' })}>
              + Equipo
            </button>
          </>
        )}
      >
        <FilterScoreboard
          label="Filtrar equipos"
          filters={countFilters(TEAM_FILTERS, rows, filter)}
          active={filter}
          onChange={setFilter}
          loading={!tree}
        />
      </Band>

      <div className="adm-canvas">
        <SectionError messages={[error]} />

        {!tree ? !error && <SectionLoading /> : (
          <>
            {canInvite && (
              <LeagueTeamInvites leagueId={league.id} invites={tree.team_invites} token={token} refresh={refresh} />
            )}

            <div className="adm-toolbar">
              <SearchBox value={view.query} onChange={view.setQuery} placeholder="Buscar por equipo, institución o ciudad" />
            </div>

            {view.page.rows.length === 0 ? (
              <NoResults onClear={filter !== 'todos' || view.query ? () => { view.setQuery(''); setFilter('todos'); } : null}>
                {rows.length === 0 ? 'Tu liga todavía no tiene equipos. Crea el primero con "+ Equipo", o invita a uno que ya esté en CFBAMX.' : 'Ningún equipo coincide con lo que buscas.'}
              </NoResults>
            ) : (
              <div className="adm-table-box">
                <div className="table-wrap">
                  <table className="data-table adm-table">
                    <caption className="adm-sr-only">Equipos de la liga</caption>
                    <thead>
                      <tr>
                        <th>Equipo</th>
                        <th className="adm-col-owner" style={{ width: '24%' }}>Juega en</th>
                        <th style={{ width: 190 }}>Administración</th>
                        <th className="col-actions" style={{ width: 120 }}><span className="adm-sr-only">Acciones</span></th>
                      </tr>
                    </thead>
                    <tbody>
                      {view.page.rows.map((tm) => (
                        <TeamRow key={tm.id} team={tm} canHandOver={canHandOver} setModal={setModal} />
                      ))}
                    </tbody>
                  </table>
                </div>
                <TableFooter view={view} noun={view.page.total === 1 ? 'equipo' : 'equipos'} />
              </div>
            )}
          </>
        )}
      </div>
    </>
  );
}

function TeamRow({ team: tm, canHandOver, setModal }) {
  const where = [tm.institution, tm.city].filter(Boolean).join(' · ');
  // Lo que la liga puede hacer depende de quién lo administra. A uno que se
  // administra solo, o que es de otra liga, no se le ofrece editarlo, entregarlo ni
  // eliminarlo: el backend lo rechaza, y ofrecerlo sería prometer algo que no se
  // puede. Sacarlo de la liga sí, siempre: es su participación, y esa es de aquí.
  const administration = teamAdministration(tm);
  const mine = administration === 'aqui';
  return (
    <tr>
      <td><Identity name={tm.name} sub={where || null} logo={tm.logo_url} round /></td>
      <td className="adm-col-owner">
        {tm.branchCount === 0
          ? <span className="adm-faint">Sin inscribir</span>
          : <span className="adm-cell-clip" title={tm.branchNames.join(', ')}>{tm.branchNames.join(' · ')}</span>}
      </td>
      <td className={administration === 'otra' ? 'lws-other-league' : undefined}>
        {administration === 'solo' && (
          <Status
            tone="on"
            check
            title="Su perfil y su acceso los llevan sus dueños desde su propio panel. Tú decides en qué torneos tuyos juega."
          >
            Se administra solo
          </Status>
        )}
        {mine && <Status title="Lo administra tu liga hasta que le entregues su perfil.">Sin entregar</Status>}
        {administration === 'otra' && (
          tm.managed_by_league_name
            ? (
              <Status title={`Su perfil lo edita ${tm.managed_by_league_name}, que lo creó. Tú decides en qué torneos tuyos juega.`}>
                Lo administra {tm.managed_by_league_name}
              </Status>
            )
            : <Status title="Nadie administra su perfil. Escríbenos si necesitas corregirlo.">Nadie lo administra</Status>
        )}
      </td>
      <td className="col-actions">
        <div className="adm-row-actions">
          {mine && (
            <button type="button" className="btn btn-ws btn-sm" onClick={() => setModal({ type: 'edit-team', team: tm })}>
              Editar
            </button>
          )}
          <RowMenu
            label={`Más acciones de ${tm.name}`}
            items={[
              mine && canHandOver && { label: 'Entregar perfil', onSelect: () => setModal({ type: 'invite-team', team: tm }) },
              mine && canHandOver && {
                label: 'Cancelar entrega',
                onSelect: () => setModal({ type: 'remove-team-owner', team: tm }),
              },
              mine && canHandOver && { divider: true, key: 'peligro' },
              { label: 'Sacar de la liga', danger: true, onSelect: () => setModal({ type: 'remove-team', team: tm }) },
              mine && { label: 'Eliminar equipo', danger: true, onSelect: () => setModal({ type: 'delete-team', team: tm }) },
            ]}
          />
        </div>
      </td>
    </tr>
  );
}
