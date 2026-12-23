import { useEffect, useRef, useState } from 'react';
import { FORMATS } from '../utils/shareCardCommon.js';
import { nombreDeArchivo } from '../utils/calendarImageFormat.js';
import Modal from './Modal.jsx';
import { IconoImagen } from './MatchIcons.jsx';

// Botón "Generar imagen" del calendario: el de una jornada completa y el de la
// temporada completa de un equipo (README, "Las imágenes del calendario"). Es uno
// solo para las dos porque lo único que cambia es qué se dibuja, y eso lo trae
// `generate(formato, fecha)`. Mismo mecanismo que StandingsImageButton.jsx: canvas 2D
// en el navegador, dos formatos fijos (publicación / historia), compartir nativo y, si
// el navegador no puede compartir archivos, descargar.
//
// `subject` es de qué es la imagen: "Jornada 5", "Temporada de BORREGOS TEC MTY". Quien
// lo usa le pone `key`: al cambiar de jornada, la imagen de la anterior ya no aplica.
export default function CalendarImageButton({ title, subject, tournament, generate }) {
  const [status, setStatus] = useState('idle'); // idle | generating | ready | error
  const [previewUrl, setPreviewUrl] = useState(null);
  const [blobByFormat, setBlobByFormat] = useState({});
  const [activeFormat, setActiveFormat] = useState('post');
  const [isSharing, setIsSharing] = useState(false);

  // La URL de la vista previa se suelta al cambiar de formato, al cerrar y al salir. Se
  // crea siempre en un evento, nunca al pintar: el modo estricto de React desmonta y
  // vuelve a montar los efectos.
  const previewRef = useRef(null);
  const mountedRef = useRef(false);
  function showPreview(blob) {
    if (previewRef.current) URL.revokeObjectURL(previewRef.current);
    previewRef.current = blob ? URL.createObjectURL(blob) : null;
    setPreviewUrl(previewRef.current);
  }
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (previewRef.current) URL.revokeObjectURL(previewRef.current);
      previewRef.current = null;
    };
  }, []);

  async function handleOpen() {
    setStatus('generating');
    try {
      // Las dos con la misma fecha de corte, aunque se dibujen por separado.
      const date = new Date();
      const [post, story] = await Promise.all([generate('post', date), generate('story', date)]);
      if (!mountedRef.current) return; // cambió de jornada mientras se dibujaba
      setBlobByFormat({ post, story });
      showPreview(post);
      setActiveFormat('post');
      setStatus('ready');
    } catch (err) {
      console.error('Error generando la imagen del calendario', err);
      setStatus('error');
    }
  }

  function selectFormat(key) {
    setActiveFormat(key);
    showPreview(blobByFormat[key]);
  }

  const fileName = () => nombreDeArchivo([subject, tournament], activeFormat);

  function handleDownload() {
    const url = URL.createObjectURL(blobByFormat[activeFormat]);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName();
    document.body.appendChild(a);
    a.click();
    a.remove();
    // Se retrasa la revocación: si se revoca de inmediato, algunos
    // navegadores cancelan la descarga en silencio.
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function handleNativeShare() {
    if (isSharing) return; // candado: evita doble clic mientras hay un share en curso
    const file = new File([blobByFormat[activeFormat]], fileName(), { type: 'image/png' });
    if (!navigator.canShare?.({ files: [file] })) {
      handleDownload();
      return;
    }
    setIsSharing(true);
    try {
      const shareTitle = [subject, tournament].filter(Boolean).join(' — ');
      await navigator.share({
        files: [file],
        title: shareTitle,
        // El link abre el calendario en esta misma jornada o en este mismo equipo.
        text: `${shareTitle}, en CFBAMX\n${window.location.href}`,
      });
    } catch {
      // Varios navegadores rechazan como AbortError sin haber mostrado nunca el panel
      // nativo. Como no se puede distinguir desde JS, siempre se descarga, para que nadie
      // se quede sin nada.
      handleDownload();
    } finally {
      setIsSharing(false);
    }
  }

  function handleClose() {
    setStatus('idle');
    showPreview(null);
    setBlobByFormat({});
  }

  return (
    <>
      <button
        className="btn btn-outline btn-sm"
        type="button"
        onClick={handleOpen}
        disabled={status === 'generating'}
      >
        {status === 'generating'
          ? 'Generando imagen…'
          : status === 'error' ? 'No se pudo generar, reintentar' : <><IconoImagen /> Generar imagen</>}
      </button>

      {status === 'ready' && (
        <Modal title={title} onClose={handleClose}>
          <div className="share-image-panel">
            <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: 8 }}>
              {Object.keys(blobByFormat).map((key) => (
                <button
                  key={key}
                  type="button"
                  className={`btn btn-sm ${activeFormat === key ? 'btn-flag' : 'btn-outline'}`}
                  onClick={() => selectFormat(key)}
                >
                  {FORMATS[key].label}
                </button>
              ))}
            </div>

            {previewUrl && (
              <img
                src={previewUrl}
                alt={`Vista previa: ${subject}`}
                style={{ width: '100%', maxWidth: 260, borderRadius: 12, border: '1px solid var(--line-strong)' }}
              />
            )}

            <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: 8 }}>
              <button className="btn btn-flag btn-sm" type="button" onClick={handleNativeShare} disabled={isSharing}>
                {isSharing ? 'Compartiendo…' : 'Compartir'}
              </button>
              <button className="btn btn-outline btn-sm" type="button" onClick={handleDownload}>
                Descargar
              </button>
              <button className="btn btn-ghost btn-sm" type="button" onClick={handleClose}>
                Cerrar
              </button>
            </div>
          </div>
        </Modal>
      )}
    </>
  );
}
