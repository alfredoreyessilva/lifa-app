// Las sedes de una liga.
import express from 'express';
import db from '../../config/db.js';
import { authRequired } from '../../middleware/auth.js';
import { leagueOwnerRequired, venueOwnerRequired } from '../../middleware/ownership.js';
import { isValidEmail, isValidUrl, isValidGoogleMapsUrl, isNonEmptyString } from '../../utils/validation.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { toNull } from './shared.js';

const router = express.Router();

function validateVenueFields({ contact_email, cover_url, address }) {
  if (contact_email && !isValidEmail(contact_email)) return 'El correo de contacto no tiene un formato válido';
  if (cover_url      && !isValidUrl(cover_url))       return 'La imagen de portada no es una dirección web válida';
  if (address        && !isValidGoogleMapsUrl(address)) return 'El link de Google Maps no es válido (debe ser un link como https://maps.app.goo.gl/… o https://www.google.com/maps/…)';
  return null;
}

router.post('/leagues/:leagueId/venues', authRequired, leagueOwnerRequired, asyncHandler(async (req, res) => {
  const {
    name, institution, cover_url, address, city, contact_phone, contact_email, sort_order,
  } = req.body;

  if (!isNonEmptyString(name)) return res.status(400).json({ error: 'El nombre de la sede es obligatorio' });
  // La ciudad es obligatoria en toda sede nueva: es lo que permite generar
  // automáticamente accesos comerciales del partido (Hotel, y a futuro
  // Vuelos) sin que un admin tenga que configurar nada por partido. Como
  // las sedes no se comparten entre ligas, cada liga la captura una sola
  // vez, al dar de alta la sede.
  if (!isNonEmptyString(city)) return res.status(400).json({ error: 'La ciudad de la sede es obligatoria' });

  const validationError = validateVenueFields({ contact_email, cover_url, address });
  if (validationError) return res.status(400).json({ error: validationError });

  const result = await db.prepare(`
    INSERT INTO venues (league_id, name, institution, cover_url, address, city, contact_phone, contact_email, sort_order)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    req.league.id,
    name.trim().toUpperCase(),
    institution   ? institution.trim().toUpperCase()   : null,
    cover_url     || null,
    address       ? address.trim()                     : null,
    city.trim().toUpperCase(),
    contact_phone ? contact_phone.trim().toUpperCase() : null,
    contact_email || null,
    sort_order    || 0,
  );

  res.status(201).json(await db.prepare('SELECT * FROM venues WHERE id = ?').get(result.lastInsertRowid));
}));

router.put('/venues/:id', authRequired, venueOwnerRequired, asyncHandler(async (req, res) => {
  const {
    name, institution, cover_url, address, city, contact_phone, contact_email, sort_order,
  } = req.body;
  const v = req.venue;

  // Igual que en la creación: la ciudad no puede quedar vacía. Esto
  // también es lo que permite "completar" (backfill) sedes viejas que se
  // crearon antes de este campo — al guardar cualquier cambio en una sede
  // vieja sin ciudad, se le exige capturarla en ese mismo momento.
  const resolvedCity = city !== undefined ? city : v.city;
  if (!isNonEmptyString(resolvedCity)) return res.status(400).json({ error: 'La ciudad de la sede es obligatoria' });

  const resolved = {
    contact_email: contact_email ?? v.contact_email,
    cover_url:     cover_url     ?? v.cover_url,
    address:       address       ?? v.address,
  };
  const validationError = validateVenueFields(resolved);
  if (validationError) return res.status(400).json({ error: validationError });

  await db.prepare(`
    UPDATE venues SET
      name          = COALESCE(?, name),
      institution   = COALESCE(?, institution),
      cover_url     = COALESCE(?, cover_url),
      address       = COALESCE(?, address),
      city          = COALESCE(?, city),
      contact_phone = COALESCE(?, contact_phone),
      contact_email = COALESCE(?, contact_email),
      sort_order    = COALESCE(?, sort_order)
    WHERE id = ?
  `).run(
    toNull(name),        toNull(institution),   toNull(cover_url),
    toNull(address),     toNull(city ? city.toUpperCase() : city), toNull(contact_phone), toNull(contact_email),
    toNull(sort_order),  v.id,
  );

  res.json(await db.prepare('SELECT * FROM venues WHERE id = ?').get(v.id));
}));

router.delete('/venues/:id', authRequired, venueOwnerRequired, asyncHandler(async (req, res) => {
  await db.prepare('DELETE FROM venues WHERE id = ?').run(req.venue.id);
  res.json({ ok: true });
}));

export default router;
