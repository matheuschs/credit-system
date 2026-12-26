import { useEffect, useRef, useState } from 'react';
import { Camera, Crop, ImagePlus, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { api } from '../services/api.js';
import Modal from './Modal.jsx';

const uuid = () => crypto.randomUUID?.() ?? `${Date.now()}-${Math.random()}`;
const MAX_SIDE = 1600;
const EMPTY = {
  customer: { full_name: '', cpf: '', phone: '', street: '', street_number: '', district: '', city: '' },
  sheet: { description: '', total: '', installments: '', sold_on: '', first_due_date: '' },
  payments: [], due_markers: [], warnings: [], ocr_text: '',
};

function canvasJpeg(source, width, height) {
  const scale = Math.min(1, MAX_SIDE / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  canvas.getContext('2d').drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.85);
}

async function resizeFile(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = reject;
      image.src = url;
    });
    return canvasJpeg(img, img.width, img.height);
  } finally {
    URL.revokeObjectURL(url);
  }
}

function rectOf(a, b) {
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) };
}

export default function ImportFichaModal({ onClose, onDone }) {
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const fileRef = useRef(null);
  const [camera, setCamera] = useState('starting'); // starting | ready | denied | unavailable
  const [preview, setPreview] = useState('');
  const [crop, setCrop] = useState(null);
  const [drag, setDrag] = useState(null);
  const [data, setData] = useState(null);
  const [errors, setErrors] = useState([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  function stopCamera() {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
  }

  async function startCamera() {
    setError('');
    setCamera('starting');
    if (!navigator.mediaDevices?.getUserMedia) {
      setCamera('unavailable');
      setError('Câmera indisponível neste navegador ou sem HTTPS. Use a galeria.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        videoRef.current.play().catch(() => {});
      }
      setCamera('ready');
    } catch (e) {
      setCamera(e.name === 'NotAllowedError' ? 'denied' : 'unavailable');
      setError('Não foi possível abrir a câmera. Verifique a permissão do navegador ou escolha uma foto da galeria.');
    }
  }

  useEffect(() => { startCamera(); return stopCamera; }, []);
  useEffect(() => {
    if (!preview && streamRef.current && videoRef.current) {
      videoRef.current.srcObject = streamRef.current;
      videoRef.current.play().catch(() => {});
    }
  }, [preview, camera]);

  function capture() {
    const video = videoRef.current;
    if (!video?.videoWidth) return;
    const dataUrl = canvasJpeg(video, video.videoWidth, video.videoHeight);
    stopCamera();
    setPreview(dataUrl);
    setCrop(null);
    setData(null);
    setErrors([]);
    setError('');
  }

  async function retake() {
    setPreview('');
    setCrop(null);
    setData(null);
    setErrors([]);
    await startCamera();
  }

  async function chooseGallery(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    stopCamera();
    setError('');
    setData(null);
    setErrors([]);
    setCrop(null);
    try {
      setPreview(await resizeFile(file));
    } catch {
      setError('Não foi possível ler essa imagem. Tente outra foto.');
    }
  }

  function pointOf(event) {
    const box = event.currentTarget.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(1, (event.clientX - box.left) / box.width)),
      y: Math.max(0, Math.min(1, (event.clientY - box.top) / box.height)),
    };
  }

  function onCropDown(event) {
    if (event.button !== 0) return;
    const p = pointOf(event);
    event.currentTarget.setPointerCapture(event.pointerId);
    setDrag({ x0: p.x, y0: p.y, x1: p.x, y1: p.y });
  }

  function onCropMove(event) {
    if (!drag) return;
    const p = pointOf(event);
    setDrag((d) => ({ ...d, x1: p.x, y1: p.y }));
  }

  function onCropUp() {
    if (!drag) return;
    const r = rectOf({ x: drag.x0, y: drag.y0 }, { x: drag.x1, y: drag.y1 });
    if (r.w >= 0.08 && r.h >= 0.08) setCrop(r);
    setDrag(null);
  }

  async function croppedImage() {
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = reject;
      el.src = preview;
    });
    const sx = crop ? Math.round(crop.x * img.width) : 0;
    const sy = crop ? Math.round(crop.y * img.height) : 0;
    const sw = crop ? Math.max(1, Math.round(crop.w * img.width)) : img.width;
    const sh = crop ? Math.max(1, Math.round(crop.h * img.height)) : img.height;
    const zoom = Math.max(1, Math.min(4, 1600 / Math.max(sw, sh)));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(sw * zoom);
    canvas.height = Math.round(sh * zoom);
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
    return { data: canvas.toDataURL('image/jpeg', 0.9).split(',')[1], mime: 'image/jpeg' };
  }

  async function analyze() {
    if (!preview) return;
    setBusy(true);
    setError('');
    setErrors([]);
    try {
      const image = await croppedImage();
      const result = await api('/credit/import/analyze', { method: 'POST', body: image, key: uuid(), retry: true });
      setData(result);
      setErrors(result.errors ?? []);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  function startManual() {
    stopCamera();
    setData(structuredClone(EMPTY));
    setErrors([]);
    setError('');
  }

  const update = (fn) => {
    setErrors([]);
    setData(fn);
  };

  async function save(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setErrors([]);
    try {
      const body = {
        customer: data.customer,
        sheet: data.sheet,
        payments: data.payments.map((p) => ({ date: p.date, amount: p.amount, balance: p.balance })),
        due_markers: data.due_markers ?? [],
        needs_review: data.warnings ?? [],
        ocr_text: data.ocr_text ?? '',
      };
      await api('/credit/import', { method: 'POST', body, key: uuid() });
      onDone();
      onClose();
    } catch (e) {
      setError(e.message);
      setErrors([e.message]);
    } finally {
      setBusy(false);
    }
  }

  const field = (group, key, label, props = {}) => (
    <label>{label}
      <input value={data[group][key] ?? ''}
        onChange={(e) => update((d) => ({ ...d, [group]: { ...d[group], [key]: e.target.value } }))} {...props} />
    </label>
  );

  const box = drag ? rectOf({ x: drag.x0, y: drag.y0 }, { x: drag.x1, y: drag.y1 }) : crop;

  return (
    <Modal title="Importar foto da ficha de crediário" onClose={onClose}>
      {error && <p role="alert">{error}</p>}
      <p className="note">Aponte a câmera para a ficha em papel e tire a foto. O texto é lido no próprio servidor (OCR), sem enviar a imagem a serviços externos, e não fica armazenado.</p>

      <input ref={fileRef} type="file" accept="image/*" onChange={chooseGallery} className="sr" aria-label="Escolher foto da galeria" />
      <div className="import-camera">
        {!preview && camera === 'starting' && <p className="loading">Abrindo câmera…</p>}
        {!preview && <video ref={videoRef} autoPlay playsInline muted className="import-video" />}
        {preview && (
          <div className="import-preview-wrap" onPointerDown={onCropDown} onPointerMove={onCropMove} onPointerUp={onCropUp} onPointerCancel={() => setDrag(null)}>
            <img src={preview} alt="Foto da ficha" className="import-preview" draggable={false} />
            {box && (
              <div className="import-crop-box" style={{ left: `${box.x * 100}%`, top: `${box.y * 100}%`, width: `${box.w * 100}%`, height: `${box.h * 100}%` }} />
            )}
          </div>
        )}
      </div>
      <div className="import-actions">
        {!preview && camera === 'ready' && <button type="button" onClick={capture}><Camera size={16} aria-hidden="true" /> Tirar foto</button>}
        {preview && (
          <>
            <button type="button" disabled={busy} onClick={analyze}><Camera size={16} aria-hidden="true" /> {busy ? 'Lendo a ficha…' : 'Analisar foto'}</button>
            {crop && <button type="button" disabled={busy} onClick={() => setCrop(null)}><Crop size={16} aria-hidden="true" /> Limpar recorte</button>}
            <button type="button" onClick={retake}><RefreshCw size={16} aria-hidden="true" /> Tirar outra foto</button>
          </>
        )}
        <button type="button" onClick={() => fileRef.current?.click()}><ImagePlus size={16} aria-hidden="true" /> Escolher da galeria</button>
        <button type="button" onClick={startManual}>Preencher manualmente</button>
      </div>
      {preview && !data && <p className="note">Se a ficha ocupar pouco da foto, arraste o mouse ou o dedo sobre o cartão para recortar antes de analisar.</p>}

      {data && (
        <form onSubmit={save}>
          {errors.length > 0 && <p role="alert">{errors.join('. ')}</p>}
          {data.warnings?.length > 0 && (
            <div className="import-warnings">
              <strong>Confira estes pontos antes de salvar</strong>
              <ul>{data.warnings.map((w, i) => <li key={i}>{w}</li>)}</ul>
            </div>
          )}
          {data.ocr_text && (
            <details className="import-ocr-text">
              <summary>Ver texto lido pelo OCR</summary>
              <pre>{data.ocr_text}</pre>
            </details>
          )}

          <h3>Cliente</h3>
          <div className="grid-form">
            {field('customer', 'full_name', 'Nome', { required: true, maxLength: 150 })}
            {field('customer', 'cpf', 'CPF', { required: true, maxLength: 20 })}
            {field('customer', 'phone', 'Telefone', { maxLength: 20 })}
            {field('customer', 'street', 'Rua', { maxLength: 120 })}
            {field('customer', 'street_number', 'Nº', { maxLength: 20 })}
            {field('customer', 'district', 'Bairro', { maxLength: 120 })}
            {field('customer', 'city', 'Cidade', { maxLength: 120 })}
          </div>

          <h3>Ficha e parcelas</h3>
          <div className="grid-form">
            {field('sheet', 'description', 'Objeto', { maxLength: 200 })}
            {field('sheet', 'total', 'Valor total', { inputMode: 'decimal', required: true })}
            {field('sheet', 'installments', 'Número de parcelas', { type: 'number', min: 1, max: 60, required: true })}
            {field('sheet', 'sold_on', 'Data da venda', { type: 'date' })}
            {field('sheet', 'first_due_date', 'Primeiro vencimento', { type: 'date' })}
          </div>

          <h3>Pagamentos da ficha</h3>
          <div className="import-payments">
            {data.payments.map((p, i) => (
              <div className="import-payment-row" key={i}>
                <label>Data<input type="date" value={p.date ?? ''} onChange={(e) => update((d) => ({ ...d, payments: d.payments.map((row, n) => (n === i ? { ...row, date: e.target.value } : row)) }))} /></label>
                <label>Valor<input inputMode="decimal" value={p.amount ?? ''} onChange={(e) => update((d) => ({ ...d, payments: d.payments.map((row, n) => (n === i ? { ...row, amount: e.target.value } : row)) }))} /></label>
                <label>Saldo<input inputMode="decimal" value={p.balance ?? ''} onChange={(e) => update((d) => ({ ...d, payments: d.payments.map((row, n) => (n === i ? { ...row, balance: e.target.value } : row)) }))} /></label>
                <button type="button" aria-label="Remover pagamento" onClick={() => update((d) => ({ ...d, payments: d.payments.filter((_, n) => n !== i) }))}><Trash2 size={16} aria-hidden="true" /></button>
              </div>
            ))}
            <button type="button" onClick={() => update((d) => ({ ...d, payments: [...d.payments, { date: '', amount: '', balance: '' }] }))}><Plus size={16} aria-hidden="true" /> Adicionar pagamento</button>
          </div>

          {data.due_markers?.length > 0 && <p className="note">Datas destacadas sem valor (não viraram pagamento): {data.due_markers.join(', ')}</p>}

          <div className="form-actions">
            <button disabled={busy}>Confirmar cadastro</button>
            <button type="button" onClick={onClose}>Cancelar</button>
          </div>
        </form>
      )}
    </Modal>
  );
}
