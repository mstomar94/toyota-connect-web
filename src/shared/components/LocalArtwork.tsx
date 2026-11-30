import { useState } from "react";

/** Prefer optional local artwork; a clone without extracted assets uses the distributed neutral illustration. */
export function LocalArtwork({
  src,
  fallback,
  alt,
}: {
  src: string;
  fallback: string;
  alt: string;
}) {
  const [failedSource, setFailedSource] = useState<string | null>(null);
  return (
    <img
      src={failedSource === src ? fallback : src}
      alt={alt}
      onError={() => setFailedSource(src)}
    />
  );
}
