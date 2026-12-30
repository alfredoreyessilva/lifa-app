import { useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext.jsx';
import { api } from '../api/client.js';
import { initials } from '../utils/matchDisplay.js';
import { puede } from '../utils/permisos.js';

// Las ligas que invitaron a este equipo y siguen esperando respuesta (README, "Un
// equipo vive en varias ligas"). Sale arriba de cualquier sección del panel: quien
// llega por la notificación entra al Resumen, pero el dueño puede estar en otra.
//
// Lo ve solo quien puede contestar, dueño y administrador. Al resto no se le
// enseña: sería un aviso sin nada que hacer.
export default function TeamLeagueInvites({ team }) {
  const { token, refreshLeagues } = useAuth();
  const [invites, setInvites] = useState([]);
  const [busy, setBusy] = useState(null);
  const [result, setResult] = useState('');
  const [error, setError] = useState('');
  const canAnswer = puede(team, 'participacion');

  // Si la consulta falla, el panel sigue igual: esto es un aviso, no una sección.
  const load = () => api.getTeamLeagueInvites(team.id, token)
    .then((d) => setInvites(d.invites))
    .catch(() => setInvites([]));

  useEffect(() => {
    setInvites([]); setResult(''); setError('');
    if (canAnswer) load();
  }, [team.id, token, canAnswer]); // eslint-disable-line react-hooks/exhaustive-deps

  async function answer(invite, accept) {
    setBusy(invite.id); setError(''); setResult('');
    try {
      await api.answerLeagueInvite(invite.id, accept, token);
      setInvites((list) => list.filter((i) => i.id !== invite.id));
      setResult(accept
        ? `${team.name} ya juega en ${invite.league.name}. Cuando la liga te inscriba en una rama, vas a poder subir tu roster en Padrón.`
        : `Le avisamos a ${invite.league.name} que no.`);
      // Las ligas del encabezado y la pestaña "Con la liga" salen de /auth/me.
      if (accept) await refreshLeagues();
    } catch (e) {
      // Lo normal aquí es que la liga la haya cancelado mientras tanto: se vuelve a
      // pedir la lista para no dejar un botón que ya no contesta nada.
      setError(e.message);
      load();
    } finally {
      setBusy(null);
    }
  }

  if (!canAnswer) return null;

  return (
    <>
      {error && <div className="form-error">{error}</div>}
      {result && <div className="form-success" role="status">{result}</div>}

      {invites.map((invite) => (
        <section key={invite.id} className="pending-tray team-league-invite" aria-label={`Invitación de ${invite.league.name}`}>
          <div className="pending-tray-head">Invitación a una liga</div>
          <div className="team-league-invite-body">
            {invite.league.logo_url
              ? <img className="team-league-invite-logo" src={invite.league.logo_url} alt="" />
              : <span className="team-league-invite-logo is-initials" aria-hidden="true">{initials(invite.league.name)}</span>}
            <div className="team-league-invite-text">
              <p><strong>{invite.league.name}</strong> quiere que {team.name} juegue en su liga.</p>
              <p className="team-league-invite-fine">
                Si aceptas, te puede inscribir en sus torneos y hacerte cargos, como la inscripción o el
                arbitraje, y ve los rosters de sus ramas. No ve tu padrón, tus cuotas ni lo que tengas con
                otra liga, y no edita tu perfil. Si después te quieres salir, se lo pides a la liga: es
                quien saca a un equipo.
              </p>
            </div>
            <div className="team-league-invite-actions">
              <button type="button" className="btn btn-ghost btn-sm" disabled={busy !== null} onClick={() => answer(invite, false)}>
                No aceptar
              </button>
              <button type="button" className="btn btn-accent btn-sm" disabled={busy !== null} onClick={() => answer(invite, true)}>
                {busy === invite.id ? 'Un momento…' : 'Aceptar'}
              </button>
            </div>
          </div>
        </section>
      ))}
    </>
  );
}
