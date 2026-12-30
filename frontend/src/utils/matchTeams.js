// El equipo que un partido ya trae guardado y que no está en la lista de la
// liga: salió de ella, se cambió el nombre, o nunca ha estado conectado (README,
// "Un partido y sus equipos").
//
// El formulario lo tiene que seguir ofreciendo. El campo es obligatorio, y sin
// esa opción el navegador no dejaba guardar ni el marcador: la única salida era
// ponerle al partido un equipo que no jugó.
//
// `teams` son los de la liga; `branchTeams`, los inscritos en la rama, donde uno
// que salió de la liga puede seguir jugando. Devuelve null si no hace falta: el
// nombre sí está en la lista, o el partido todavía no tiene. Si no:
//
//   value  → el nombre tal como lo guarda el partido.
//   label  → cómo sale en la lista. Corto: el campo cerrado corta lo que no cabe.
//   note   → la razón completa, para debajo del campo. null si no está conectado:
//            eso se avisa aparte, porque así el partido no cuenta en la tabla.
//   linked → si el partido está conectado con un equipo.
//   today  → cómo se llama hoy ese equipo, si se sabe: con ese nombre está
//            inscrito en la rama.
const igual = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();

export function savedTeamOption(name, teamId, teams, branchTeams) {
  if (!String(name || '').trim()) return null;
  if ((teams || []).some((t) => igual(t.name, name))) return null;
  if (!teamId) return { value: name, label: `${name} (sin conectar)`, note: null, linked: false, today: null };

  const enLaLiga = (teams || []).find((t) => t.id === teamId);
  const enLaRama = (branchTeams || []).find((t) => t.id === teamId);
  return {
    value: name,
    label: enLaLiga ? `${name} (nombre anterior)` : `${name} (fuera de la liga)`,
    note: enLaLiga ? `Hoy se llama ${enLaLiga.name}.` : 'Ya no está en tu liga. Puedes guardar sin cambiarlo.',
    linked: true,
    today: (enLaLiga || enLaRama)?.name ?? null,
  };
}
