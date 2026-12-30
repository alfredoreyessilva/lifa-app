import { useState } from 'react';
import { api } from '../../api/client.js';
import { formatDate } from '../admin/AdminKit.jsx';

// Las invitaciones sin contestar, arriba de la tabla de Equipos (README, "Un equipo
// vive en varias ligas"). Primero las que le toca contestar a esta liga, por un
// equipo suyo que todavía no entrega; luego las que mandó y siguen esperando.
export default function LeagueTeamInvites({ leagueId, invites, token, refresh }) {
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState('');
  const received = invites?.received ?? [];
  const sent = invites?.sent ?? [];

  // Con error también se refresca: lo normal es que alguien la haya contestado o
  // cancelado mientras tanto, y el renglón ya no aplica.
  async function run(id, action) {
    setBusy(id); setError('');
    try { await action(); } catch (e) { setError(e.message); }
    await refresh();
    setBusy(null);
  }

  if (received.length + sent.length === 0 && !error) return null;

  return (
    <>
      {error && <div className="form-error">{error}</div>}

      {received.length > 0 && (
        <section className="adm-attention" aria-label="Invitaciones por contestar">
          {received.map((i) => (
            <div key={i.id} className="adm-attention-row is-ask lws-invite-row">
              <span className="adm-status-dot" aria-hidden="true" />
              <span className="adm-attention-text">
                {i.league.name} invitó a {i.team.name} a jugar en su liga
                <span className="lws-attention-where">
                  Contestas tú porque todavía no le entregas su perfil. Sigue jugando contigo igual.
                </span>
              </span>
              <span className="lws-invite-actions">
                <button type="button" className="btn btn-ws btn-sm" disabled={busy !== null}
                  onClick={() => run(i.id, () => api.answerLeagueInvite(i.id, false, token))}>
                  No aceptar
                </button>
                <button type="button" className="btn btn-flag btn-sm" disabled={busy !== null}
                  onClick={() => run(i.id, () => api.answerLeagueInvite(i.id, true, token))}>
                  {busy === i.id ? 'Un momento…' : 'Aceptar'}
                </button>
              </span>
            </div>
          ))}
        </section>
      )}

      {sent.length > 0 && (
        <section className="lws-invites-sent" aria-labelledby="lws-invites-sent-title">
          <h2 id="lws-invites-sent-title">
            {sent.length === 1 ? 'Invitaste a un equipo y falta que conteste' : `Invitaste a ${sent.length} equipos y falta que contesten`}
          </h2>
          <ul>
            {sent.map((i) => (
              <li key={i.id} className="lws-invite-row">
                <span className="adm-attention-text">
                  {i.team.name}
                  <span className="lws-attention-where">
                    Invitado el {formatDate(i.created_at)}
                    {i.answered_by && i.answered_by !== i.team.name ? `. Contesta ${i.answered_by}, que todavía lo administra` : ''}
                  </span>
                </span>
                <button type="button" className="btn btn-ws btn-sm" aria-label={`Cancelar la invitación a ${i.team.name}`}
                  disabled={busy !== null}
                  onClick={() => run(i.id, () => api.cancelLeagueInvite(leagueId, i.id, token))}>
                  {busy === i.id ? 'Cancelando…' : 'Cancelar'}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
