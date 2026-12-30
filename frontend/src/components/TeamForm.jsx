import { useState, useRef } from 'react';
import { api } from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';
import { required, maxLength, validEmail, validUrl, validGoogleMapsUrl, runValidations } from '../utils/validation.js';
import CharField from './CharField.jsx';
import LinkListField from './LinkListField.jsx';
import { useTeamPaint } from '../utils/useTeamPaint.js';

// ─── helpers ────────────────────────────────────────────────────────────────
function initials(name) {
  return (name || '')
    .split(' ')
    .filter((w) => w.length > 2 || /^[A-ZÁÉÍÓÚÑ]/.test(w))
    .slice(0, 2)
    .map((w) => w[0])
    .join('')
    .toUpperCase();
}

// Botón de subida de imagen reutilizable dentro del formulario
function UploadButton({ onUploaded, label, disabled }) {
  const { token } = useAuth();
  const ref = useRef(null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState('');

  async function handleChange(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadError('');
    setUploading(true);
    try {
      const { url } = await api.uploadImage(file, token);
      const absolute = url.startsWith('http') ? url : `${import.meta.env.VITE_API_URL || ''}${url}`;
      onUploaded(absolute);
    } catch (err) {
      setUploadError(err.message);
    } finally {
      setUploading(false);
      // reset para poder subir el mismo archivo de nuevo si quieren
      e.target.value = '';
    }
  }

  return (
    <div>
      <input type="file" accept="image/*" ref={ref} onChange={handleChange} style={{ display: 'none' }} />
      <button
        type="button"
        className="btn btn-outline btn-sm"
        onClick={() => ref.current?.click()}
        disabled={uploading || disabled}
      >
        {uploading ? 'Subiendo…' : label}
      </button>
      {uploadError && <div className="form-error" style={{ marginTop: 6 }}>{uploadError}</div>}
    </div>
  );
}

// ─── componente principal ────────────────────────────────────────────────────
// "independent" = true solo para un equipo SIN liga (registrado desde
// /registrar-equipo o editado desde su propio panel sin liga de origen).
// Ahí, y solo ahí, se muestran país/descripción (viven en la organización
// del equipo, no en "teams") y el interruptor de aparecer en el home — un
// equipo de liga sigue exactamente igual que antes, sin estos campos. El que
// juega en una liga sin publicar tiene ese interruptor en su perfil, no aquí
// (TeamProfileSection).
export default function TeamForm({ initial, onSubmit, onCancel, submitLabel, independent = false, countries = [] }) {
  const [form, setForm] = useState({
    name:          initial?.name          || '',
    logo_url:      initial?.logo_url      || '',
    away_logo_url: initial?.away_logo_url || '',
    cover_url:     initial?.cover_url     || '',
    // "Ubicación" (`location`) ya no se edita: se partió en ciudad,
    // institución y link de Google Maps, y la columna vieja se quedó como
    // respaldo (README, "La ficha de un equipo").
    city:          initial?.city          || '',
    institution:   initial?.institution   || '',
    maps_url:      initial?.maps_url      || '',
    contact_email: initial?.contact_email || '',
    contact_phone: initial?.contact_phone || '',
    facebook_url:  initial?.facebook_url  || '',
    instagram_url: initial?.instagram_url || '',
    twitter_url:   initial?.twitter_url   || '',
    website_url:   initial?.website_url   || '',
    home_stream_links: initial?.home_stream_links || [],
    away_stream_links: initial?.away_stream_links || [],
    home_ticket_links: initial?.home_ticket_links || [],
    away_ticket_links: initial?.away_ticket_links || [],
    country_id:        initial?.country_id  || '',
    description:       initial?.description || '',
    show_on_platform:  initial?.show_on_platform ?? false,
    brand_color:       initial?.brand_color   || '',
  });
  const [error, setError]   = useState('');
  const [loading, setLoading] = useState(false);
  const pintura = useTeamPaint(form.logo_url, form.brand_color, { alInstante: true });

  function update(key, value) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  async function submit(e) {
    e.preventDefault();
    setError('');

    const validationError = runValidations([
      () => required(form.name,          'El nombre del equipo'),
      () => maxLength(form.name, 80,     'El nombre del equipo'),
      () => validEmail(form.contact_email),
      () => validGoogleMapsUrl(form.maps_url, 'El link de la ubicación'),
      () => validUrl(form.facebook_url,  'El enlace de Facebook'),
      () => validUrl(form.instagram_url, 'El enlace de Instagram'),
      () => validUrl(form.twitter_url,   'El enlace de X / Twitter'),
      () => validUrl(form.website_url,   'El sitio web'),
      () => validUrl(form.cover_url,     'La imagen de portada'),
    ]);
    if (validationError) { setError(validationError); return; }

    setLoading(true);
    // País y descripción viven en la ORGANIZACIÓN del equipo, no en "teams", y
    // solo se editan en el formulario del equipo independiente. Desde el panel
    // de liga ni siquiera se muestran, así que tampoco se mandan: mandarlos con
    // el valor con el que arrancó el formulario pisaba la descripción de la
    // organización con una cadena vacía. Con el interruptor del home pasa lo
    // mismo: apagaría el que se acaba de prender en el perfil, con este
    // formulario abierto.
    const { country_id, description, show_on_platform, ...resto } = form;
    try {
      await onSubmit({
        ...resto,
        name:          form.name.trim(),
        city:          form.city.trim(),
        institution:   form.institution.trim(),
        maps_url:      form.maps_url.trim(),
        contact_email: form.contact_email.trim(),
        contact_phone: form.contact_phone.trim(),
        facebook_url:  form.facebook_url.trim(),
        instagram_url: form.instagram_url.trim(),
        twitter_url:   form.twitter_url.trim(),
        website_url:   form.website_url.trim(),
        cover_url:     form.cover_url.trim(),
        // Vacío se manda como null para que el panel caiga de vuelta al
        // amarillo de CFBAMX en vez de guardar una cadena vacía.
        brand_color:   form.brand_color.trim() || null,
        // El <select> de país manda '' cuando no hay ninguno elegido, y del
        // otro lado es una columna INTEGER: '' la truena (22P02) y el guardado
        // completo respondía "Error interno del servidor".
        ...(independent ? { country_id: country_id || null, description, show_on_platform } : {}),
      });
    } catch (e) {
      setError(e.message);
      setLoading(false);
    }
  }

  const hasContact = form.city || form.institution || form.maps_url || form.contact_email || form.contact_phone;
  const hasLinks   = form.facebook_url || form.instagram_url || form.twitter_url || form.website_url;

  return (
    <form onSubmit={submit}>
      {error && <div className="form-error">{error}</div>}

      {/* ── PREVIEW CARD (idéntica a TeamInfoPanel) ── */}
      <div className="team-editor-preview ficha-de-equipo" style={{ '--eq': pintura.fondo }}>

        {/* BANNER */}
        <div className="team-profile-banner team-editor-banner">
          {form.cover_url && (
            <img src={form.cover_url} alt="Portada" className="team-editor-cover-img" />
          )}
          {/* overlay oscuro para que los botones se lean */}
          <div className="team-editor-banner-overlay" />

          {/* botones de edición sobre el banner */}
          <div className="team-editor-banner-actions">
            <UploadButton
              label={form.cover_url ? '📷 Cambiar portada' : '📷 Subir portada'}
              onUploaded={(url) => update('cover_url', url)}
              disabled={loading}
            />
            {form.cover_url && (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => update('cover_url', '')}
              >
                Quitar
              </button>
            )}
          </div>
        </div>

        {/* LOGO + botones de edición */}
        <div className="team-profile-logo-wrap">
          <div className="team-editor-logo-wrap">
            <div className="team-profile-logo">
              {form.logo_url
                ? <img src={form.logo_url} alt={form.name || 'Logo'} />
                : <span>{initials(form.name) || '?'}</span>}
            </div>
            <div className="team-editor-logo-actions">
              <UploadButton
                label="📷 Logo"
                onUploaded={(url) => update('logo_url', url)}
                disabled={loading}
              />
              {form.logo_url && (
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => update('logo_url', '')}>
                  Quitar
                </button>
              )}
            </div>
          </div>
        </div>

        {/* CUERPO */}
        <div className="team-profile-body">

          {/* Logo de visitante — opcional, solo aparece en partidos donde
              este equipo juega de visita (útil ej. para que dos cascos
              queden viendo de frente uno al otro en vez de en la misma
              dirección). Si no se sube uno, se usa el logo normal. */}
          <div className="team-profile-section" style={{ textAlign: 'left', marginBottom: 16 }}>
            <div style={{ fontSize: 11, letterSpacing: '0.15em', color: 'var(--flag)', textTransform: 'uppercase', marginBottom: 6, fontFamily: 'var(--font-eyebrow)' }}>
              Logo de visitante (opcional)
            </div>
            <div style={{ fontSize: 12, color: 'var(--ink-dim)', marginBottom: 10 }}>
              Se usa en vez del logo normal solo cuando este equipo juega de visitante — por ejemplo,
              si usan un casco como logo, así puedes tener uno viendo hacia el otro lado. Si no subes
              uno, se usa el logo normal como siempre.
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <div className="team-profile-logo" style={{ width: 56, height: 56 }}>
                {form.away_logo_url
                  ? <img src={form.away_logo_url} alt={`${form.name || 'Logo'} (visitante)`} />
                  : <span style={{ fontSize: 11, color: 'var(--ink-dim)' }}>Sin logo</span>}
              </div>
              <div className="team-editor-logo-actions">
                <UploadButton
                  label={form.away_logo_url ? '📷 Cambiar' : '📷 Subir'}
                  onUploaded={(url) => update('away_logo_url', url)}
                  disabled={loading}
                />
                {form.away_logo_url && (
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => update('away_logo_url', '')}>
                    Quitar
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Nombre */}
          <div className="field" style={{ marginBottom: 16 }}>
            <label style={{ textAlign: 'center', display: 'block', fontSize: 11, letterSpacing: '0.15em', color: 'var(--ink-dim)', textTransform: 'uppercase' }}>
              Nombre del equipo
            </label>
            <input
              required
              value={form.name}
              onChange={(e) => update('name', e.target.value.toUpperCase())}
              placeholder="Ej. Mayas CDMX"
              style={{ textAlign: 'center', fontSize: 20, fontFamily: 'var(--font-display)' }}
            />
          </div>

          {/* Información de contacto */}
          <div className="team-profile-section" style={{ textAlign: 'left', marginBottom: 16 }}>
            <div style={{ fontSize: 11, letterSpacing: '0.15em', color: 'var(--flag)', textTransform: 'uppercase', marginBottom: 10, fontFamily: 'var(--font-eyebrow)' }}>
              Información de contacto
            </div>

            <div className="field-row">
              <div className="field">
                <label>🌎 Ciudad</label>
                <CharField max={80} uppercase value={form.city} onChange={(e) => update('city', e.target.value)} placeholder="Ej. Monterrey" />
              </div>
              <div className="field">
                <label>🏫 Institución</label>
                <CharField max={80} uppercase value={form.institution} onChange={(e) => update('institution', e.target.value)} placeholder="Ej. UANL" />
              </div>
            </div>
            {/* Sin mayúsculas: el link corto de "Compartir" distingue
                mayúsculas y dejaría de abrir. */}
            <div className="field" style={{ marginTop: 8 }}>
              <label>📍 Link de Google Maps</label>
              <input inputMode="url" value={form.maps_url} onChange={(e) => update('maps_url', e.target.value)} placeholder="https://maps.app.goo.gl/…" />
            </div>
            <div className="field-row" style={{ marginTop: 8 }}>
              <div className="field">
                <label>✉️ Correo</label>
                <input type="email" value={form.contact_email} onChange={(e) => update('contact_email', e.target.value)} />
              </div>
              <div className="field">
                <label>📞 Teléfono</label>
                <CharField max={20} uppercase value={form.contact_phone} onChange={(e) => update('contact_phone', e.target.value)} />
              </div>
            </div>
          </div>

          {/* Color del club — identidad, no contacto. Solo pinta el panel de
              trabajo del equipo (ver utils/color.js); el sitio público no
              cambia de color. */}
          <div className="team-profile-section" style={{ textAlign: 'left', marginBottom: 16 }}>
            <div style={{ fontSize: 11, letterSpacing: '0.15em', color: 'var(--flag)', textTransform: 'uppercase', marginBottom: 10, fontFamily: 'var(--font-eyebrow)' }}>
              Color del club
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <input
                type="color"
                value={form.brand_color || '#ffd23f'}
                onChange={(e) => update('brand_color', e.target.value)}
                style={{ width: 48, height: 36, padding: 2, cursor: 'pointer' }}
                aria-label="Color del club"
              />
              <input
                value={form.brand_color}
                onChange={(e) => update('brand_color', e.target.value)}
                placeholder="#1B5E20"
                style={{ flex: 1 }}
              />
              {form.brand_color && (
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => update('brand_color', '')}>
                  Quitar
                </button>
              )}
            </div>
            <small style={{ color: 'var(--ink-dim)' }}>
              Pinta tu panel de trabajo y el estado de cuenta que ven tus jugadores. Si lo dejas
              vacío se usa el amarillo de CFBAMX.
            </small>
          </div>

          {/* Redes sociales */}
          <div className="team-profile-section" style={{ textAlign: 'left', marginBottom: 16 }}>
            <div style={{ fontSize: 11, letterSpacing: '0.15em', color: 'var(--flag)', textTransform: 'uppercase', marginBottom: 10, fontFamily: 'var(--font-eyebrow)' }}>
              Redes y sitio web
            </div>
            <div className="field">
              <label>Facebook</label>
              <input value={form.facebook_url} onChange={(e) => update('facebook_url', e.target.value)} placeholder="https://facebook.com/…" />
            </div>
            <div className="field">
              <label>Instagram</label>
              <input value={form.instagram_url} onChange={(e) => update('instagram_url', e.target.value)} placeholder="https://instagram.com/…" />
            </div>
            <div className="field">
              <label>X / Twitter</label>
              <input value={form.twitter_url} onChange={(e) => update('twitter_url', e.target.value)} placeholder="https://x.com/…" />
            </div>
            <div className="field">
              <label>Sitio web</label>
              <input value={form.website_url} onChange={(e) => update('website_url', e.target.value)} placeholder="https://…" />
            </div>
          </div>

          {/* Identidad del equipo (país/descripción) — solo aplica a un
              equipo independiente: viven en su organización, no en "teams",
              y no tienen sentido para un equipo que ya hereda esos datos
              de su liga. */}
          {independent && (
            <div className="team-profile-section" style={{ textAlign: 'left', marginBottom: 16 }}>
              <div style={{ fontSize: 11, letterSpacing: '0.15em', color: 'var(--flag)', textTransform: 'uppercase', marginBottom: 10, fontFamily: 'var(--font-eyebrow)' }}>
                Identidad del equipo
              </div>
              <div className="field">
                <label>País</label>
                <select value={form.country_id} onChange={(e) => update('country_id', e.target.value)}>
                  <option value="">Selecciona…</option>
                  {countries.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label>Descripción</label>
                <CharField as="textarea" max={400} value={form.description} onChange={(e) => update('description', e.target.value)} />
              </div>
            </div>
          )}

          {/* Aparecer en el home — decisión personal del equipo, sin
              aprobación de nadie: solo aplica a un equipo independiente
              (uno de liga ya aparece si su liga es pública, sin este
              interruptor). Se puede prender o apagar en cualquier momento. */}
          {independent && (
            <div className="team-profile-section" style={{ textAlign: 'left', marginBottom: 16 }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={form.show_on_platform}
                  onChange={(e) => update('show_on_platform', e.target.checked)}
                />
                <span>Mostrar mi equipo en el home de CFBAMX</span>
              </label>
              <div style={{ fontSize: 12, color: 'var(--ink-dim)', marginTop: 6 }}>
                Es tu decisión: puedes usar todas las herramientas de tu equipo sin aparecer aquí, y activarlo o desactivarlo cuando quieras desde tu panel.
              </div>
            </div>
          )}

          {/* Links predeterminados de transmisión y boletos */}
          <div className="team-profile-section" style={{ textAlign: 'left', marginBottom: 16 }}>
            <div style={{ fontSize: 11, letterSpacing: '0.15em', color: 'var(--flag)', textTransform: 'uppercase', marginBottom: 10, fontFamily: 'var(--font-eyebrow)' }}>
              Links predeterminados
            </div>
            <div style={{ fontSize: 12, color: 'var(--ink-dim)', marginBottom: 12 }}>
              Salen solos en la página de cada partido de este equipo: los de casa cuando juega de local y los de visita cuando juega de visitante, junto a los que ponga la liga. Si los cambias aquí, cambian en todos sus partidos; los de la liga no se tocan.
            </div>

            <LinkListField
              label="Transmisión — cuando juega en casa"
              links={form.home_stream_links}
              onChange={(v) => update('home_stream_links', v)}
            />
            <LinkListField
              label="Transmisión — cuando juega de visita"
              links={form.away_stream_links}
              onChange={(v) => update('away_stream_links', v)}
            />
            <LinkListField
              label="Boletos — cuando juega en casa"
              links={form.home_ticket_links}
              onChange={(v) => update('home_ticket_links', v)}
            />
            <LinkListField
              label="Boletos — cuando juega de visita"
              links={form.away_ticket_links}
              onChange={(v) => update('away_ticket_links', v)}
            />
          </div>

          {/* Preview de cómo se verá en público */}
          {(hasContact || hasLinks) && (
            <div style={{ fontSize: 11, color: 'var(--ink-dim)', textAlign: 'center', marginBottom: 8, fontFamily: 'var(--font-eyebrow)', letterSpacing: '0.1em', textTransform: 'uppercase' }}>
              Así se verá en la vista pública
            </div>
          )}

          {hasContact && (
            <div className="team-profile-section" style={{ pointerEvents: 'none', opacity: 0.7 }}>
              {form.institution   && <div className="team-info-row">🏫 {form.institution}</div>}
              {form.city          && <div className="team-info-row">🌎 {form.city}</div>}
              {form.maps_url      && <div className="team-info-row">📍 Ver en Google Maps</div>}
              {form.contact_email && <div className="team-info-row">✉️ {form.contact_email}</div>}
              {form.contact_phone && <div className="team-info-row">📞 {form.contact_phone}</div>}
            </div>
          )}

          {hasLinks && (
            <div className="team-info-links" style={{ pointerEvents: 'none', opacity: 0.7 }}>
              {form.facebook_url  && <span className="btn btn-outline btn-sm">Facebook</span>}
              {form.instagram_url && <span className="btn btn-outline btn-sm">Instagram</span>}
              {form.twitter_url   && <span className="btn btn-outline btn-sm">X / Twitter</span>}
              {form.website_url   && <span className="btn btn-outline btn-sm">Sitio web</span>}
            </div>
          )}

        </div>
      </div>
      {/* ── FIN PREVIEW ── */}

      <div className="modal-actions">
        <button type="button" className="btn btn-ghost" onClick={onCancel}>Cancelar</button>
        <button className="btn btn-flag" disabled={loading}>{loading ? 'Guardando…' : submitLabel}</button>
      </div>
    </form>
  );
}
