import { useEffect, useState } from 'react';
import { Image } from 'lucide-react';

export default function ImagePreview({ file }) {
  const [src, setSrc] = useState('');
  useEffect(() => {
    if (!/^image\/(png|jpeg|webp|gif|avif)$/.test(file.mime)) return;
    const url = URL.createObjectURL(new Blob([file.data], { type: file.mime }));
    setSrc(url);
    return () => URL.revokeObjectURL(url);
  }, [file.id, file.mime]);
  return src ? (
    <img className="attachment-preview" src={src} alt={file.name} />
  ) : (
    <Image size={20} />
  );
}
