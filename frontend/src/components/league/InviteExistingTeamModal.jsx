import { useEffect, useState } from 'react';
import { api } from '../../api/client.js';
import Modal from '../Modal.jsx';
import { Identity, SearchBox } from '../admin/AdminKit.jsx';
import { inviteOption } from '../../utils/leaguePanel.js';

// "Invitar equipo": uno que ya existe en CFBAMX entra a la liga cuando acepta
// (README, "Un equipo vive en varias ligas"). Uno nuevo se crea con "+ Equipo".
//
// Se busca escribiendo, y no de una lista: son cientos, y la liga viene por uno. La
// búsqueda la decide el backend: solo salen equipos que ya son públicos, y los que
// esta liga creó y sacó.
export default function InviteExistingTeamModal({ leagueId, token, onClose, onChanged }) {
  const [query, setQuery] = useState('');
  const [found, setFound] = useState(null); // { q, teams } · null = sin buscar
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState('');
  const q = query.trim();

  useEffect(() => {
    if (q.length < 2) { setFound(null); return undefined; }
    let alive = true;
    // Un respiro entre tecla y tecla. `alive` descarta la respuesta de una búsqueda
    // vieja que llegue después de la nueva.
    const timer = setTimeout(() => {
      api.searchTeamsToInvite(leagueId, q, token)
        .then((d) => { if (alive) { setFound({ q, teams: d.teams }); setError(''); } })
        .catch((e) => { if (alive) setError(e.message); });
    }, 250);
    return () => { alive = false; clearTimeout(timer); };
  }, [q, leagueId, token]);

  async function invite(team) {
    setBusy(team.id); setError('');
    try {
      const { joined } = await api.inviteTeamToLeague(leagueId, team.id, token);
      setFound((f) => ({
        ...f,
        teams: f.teams.map((t) => (t.id === team.id ? { ...t, is_member: joined, is_invited: !joined } : t)),
      }));
      onChanged();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <Modal title="Invitar equipo" onClose={onClose}>
      <div className="adm-add-member">
        <p className="adm-modal-note lws-invite-note">
          Para un equipo que ya está en CFBAMX, aunque juegue en otra liga. Le llega tu invitación y entra
          a la tuya cuando la acepta.
        </p>

        <SearchBox value={query} onChange={setQuery} placeholder="Buscar por equipo, institución o ciudad" />
        {error && <div className="form-error">{error}</div>}

        {!found ? (
          <p className="adm-pick-foot">{q.length < 2 ? 'Escribe al menos dos letras.' : 'Buscando…'}</p>
        ) : found.teams.length === 0 ? (
          <p className="adm-pick-foot">
            Ningún equipo coincide con «{found.q}». Si todavía no está en CFBAMX, créalo con &quot;+ Equipo&quot;.
            Si ya está y no sale, es porque no es público: pídele que se muestre en el home.
          </p>
        ) : (
          <ul className="adm-pick-list lws-invite-list">
            {found.teams.map((team) => {
              const { sub, state, action } = inviteOption(team);
              return (
                <li key={team.id} className={`adm-pick${action ? '' : ' is-disabled'}`}>
                  <Identity name={team.name} sub={sub} logo={team.logo_url} round />
                  {action ? (
                    <button
                      type="button"
                      className="btn btn-ws btn-sm"
                      aria-label={`${action} a ${team.name}`}
                      disabled={busy !== null}
                      onClick={() => invite(team)}
                    >
                      {busy === team.id ? 'Un momento…' : action}
                    </button>
                  ) : <span className="adm-pick-state">{state}</span>}
                </li>
              );
            })}
          </ul>
        )}

        <div className="modal-actions">
          <button type="button" className="btn btn-accent" onClick={onClose}>Listo</button>
        </div>
      </div>
    </Modal>
  );
}
