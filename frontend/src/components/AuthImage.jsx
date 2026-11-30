import { useEffect, useState } from 'react';
import { User } from 'lucide-react';
import api from '../services/api';

/** Loads a protected file (photo) through the API with the bearer token and shows it; falls back to a placeholder. */
export default function AuthImage({ fileId, alt, className = '', size = 40 }) {
  const [src, setSrc] = useState(null);
  useEffect(() => {
    if (!fileId) { setSrc(null); return undefined; }
    let url; let alive = true;
    api.get(`/files/${fileId}`, { responseType: 'blob' })
      .then((r) => { if (alive) { url = URL.createObjectURL(r.data); setSrc(url); } })
      .catch(() => alive && setSrc(null));
    return () => { alive = false; if (url) URL.revokeObjectURL(url); };
  }, [fileId]);
  const box = { width: size, height: size };
  return src
    ? <img src={src} alt={alt} style={box} className={`rounded-full object-cover ${className}`} />
    : <span style={box} className={`inline-flex items-center justify-center rounded-full bg-primary-50 text-primary-600 ${className}`} role="img" aria-label={alt}><User size={size * 0.5} /></span>;
}

/** Opens or downloads a blob returned by the API (PDF/Excel) without exposing the token in a URL. */
export function openBlob(blob, filename, { download = false } = {}) {
  const url = URL.createObjectURL(blob);
  if (download) {
    const a = document.createElement('a');
    a.href = url; a.download = filename; a.click();
  } else window.open(url, '_blank', 'noopener');
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
