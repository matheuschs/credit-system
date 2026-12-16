import { useEffect, useRef } from 'react';
import { X } from 'lucide-react';

export default function Modal({ title, onClose, children }) {
  const ref = useRef(null);
  useEffect(() => { ref.current.showModal(); }, []);
  return (
    <dialog ref={ref} className="modal" onClose={onClose} onClick={(e) => e.target === ref.current && ref.current.close()}>
      <div className="modal-head">
        <h2>{title}</h2>
        <button className="ghost" onClick={() => ref.current.close()} aria-label="Fechar"><X size={18} aria-hidden="true" /></button>
      </div>
      <div className="modal-body">{children}</div>
    </dialog>
  );
}
