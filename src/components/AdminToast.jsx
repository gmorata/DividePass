import { useEffect } from 'react';
import { CheckCircle2, AlertTriangle, X } from 'lucide-react';
import './AdminToast.css';

/** Rola a área do admin (contêiner interno) e a janela para o topo. */
export function scrollAdminToTop() {
  document.querySelectorAll('.admin-content, [data-scroll-container]').forEach((el) => {
    el.scrollTo({ top: 0, behavior: 'smooth' });
  });
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

/**
 * Toast visível do admin. Aceita string (sucesso) ou { type, message }.
 * Fica fixo no topo, acima de tudo, com texto branco legível — o toast
 * antigo do GroupForm tinha texto verde translúcido sobre fundo verde
 * (invisível), por isso "salvar não mostrava nada".
 */
export default function AdminToast({ toast, onClose }) {
  const message = typeof toast === 'string' ? toast : (toast?.message || toast?.text);
  const type = typeof toast === 'string' ? 'success' : (toast?.type || 'success');

  useEffect(() => {
    if (!message) return undefined;
    const t = setTimeout(onClose, type === 'error' ? 7000 : 4500);
    return () => clearTimeout(t);
  }, [message, type, onClose]);

  if (!message) return null;
  const Icon = type === 'error' ? AlertTriangle : CheckCircle2;
  return (
    <div className={`admin-toast admin-toast--${type}`} role={type === 'error' ? 'alert' : 'status'} aria-live="polite">
      <Icon size={20} />
      <span>{message}</span>
      <button type="button" onClick={onClose} aria-label="Fechar aviso"><X size={16} /></button>
    </div>
  );
}
