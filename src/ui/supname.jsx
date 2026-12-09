// Nome da loja com a cidade ao lado (e "entrega no SA" quando o orçamento é do SA).
import { cityTag } from '../lib/places.js';
import { Icon } from './kit.jsx';
import { MapPin, Truck } from 'lucide';

export function SupName({ s, sa = false }) {
  if (!s) return 'Loja';
  const city = cityTag(s);
  return (
    <>
      {s.name}
      {city && (
        <span class="supcity">
          <Icon i={MapPin} size={12} />
          {city}
        </span>
      )}
      {sa && s.deliversSA && (
        <span class="tag tag--sa" title="Esta loja entrega no SA">
          <Icon i={Truck} size={12} />
          entrega no SA
        </span>
      )}
    </>
  );
}
