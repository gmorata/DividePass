import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Loader2, AlertTriangle } from 'lucide-react';
import { supabase } from '../../lib/supabase';

/* Rota DividePass do link de entrega: /acesso/:source/:id
 *
 * O endereço que o cliente vê/copia/compartilha é este (dividepass.com).
 * Logado, pede o destino à Edge Function delivery-redirect — que só
 * resolve para o dono da entrega ou admin, sem parâmetro de URL (nada
 * de open redirect) e com 404 genérico para id alheio/inexistente.
 * O destino real nunca é exibido nesta tela; só a navegação acontece. */
export default function DeliveryRedirect() {
  const { source, id } = useParams();
  const [erro, setErro] = useState('');

  useEffect(() => {
    let cancelado = false;
    (async () => {
      try {
        const { data, error } = await supabase.functions.invoke('delivery-redirect', {
          body: { source, id },
        });
        if (cancelado) return;
        const destino = data?.redirect_url;
        if (error || !destino || !/^https?:\/\//i.test(destino)) {
          setErro('Não encontrei este acesso na sua conta. Confira se você entrou com o mesmo e-mail da compra.');
          return;
        }
        window.location.replace(destino);
      } catch {
        if (!cancelado) setErro('Não foi possível abrir seu acesso agora. Tente de novo em instantes.');
      }
    })();
    return () => { cancelado = true; };
  }, [source, id]);

  return (
    <div className="fade-in" style={{ maxWidth: 520, margin: '4rem auto', padding: '0 1rem', textAlign: 'center' }}>
      {erro ? (
        <>
          <AlertTriangle size={36} />
          <h1>Acesso não encontrado</h1>
          <p>{erro}</p>
          <p><Link to="/dashboard/entregas">Ver minhas entregas</Link></p>
        </>
      ) : (
        <>
          <Loader2 size={36} className="spin" />
          <h1>Abrindo seu acesso…</h1>
          <p>Um instante, estamos preparando sua entrega DividePass.</p>
        </>
      )}
    </div>
  );
}
