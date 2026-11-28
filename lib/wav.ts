// Assemblage de fichiers WAV (même format) en un seul, et détection du format d'un fichier audio.
// Pur (Buffer uniquement) : testable avec `node --test`.

/** Repère un bloc RIFF (« fmt  », « data »…) et renvoie son contenu. */
function findChunk(wav: Buffer, id: string): Buffer | null {
  let pos = 12; // après « RIFF » + taille + « WAVE »
  while (pos + 8 <= wav.length) {
    const name = wav.toString("ascii", pos, pos + 4);
    const size = wav.readUInt32LE(pos + 4);
    const start = pos + 8;
    if (name === id) return wav.subarray(start, Math.min(start + size, wav.length));
    pos = start + size + (size % 2); // les blocs sont alignés sur 2 octets
  }
  return null;
}

export const isWav = (buf: Buffer): boolean =>
  buf.length >= 12 && buf.toString("ascii", 0, 4) === "RIFF" && buf.toString("ascii", 8, 12) === "WAVE";

/** MP3 : balise ID3 ou trame MPEG (11 bits de synchronisation à 1). */
export const isMp3 = (buf: Buffer): boolean =>
  buf.length >= 3 && (buf.toString("ascii", 0, 3) === "ID3" || (buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0));

/** Un WAV unique : le format du premier fichier, les échantillons de tous mis bout à bout. */
export function mergeWav(parts: Buffer[]): Buffer {
  if (!parts.length) throw new Error("Aucun morceau audio à assembler");
  const fmt = findChunk(parts[0], "fmt ");
  if (!fmt) throw new Error("Morceau WAV sans en-tête de format");
  const datas = parts.map((p, i) => {
    const d = findChunk(p, "data");
    if (!d) throw new Error(`Morceau ${i + 1} : données audio absentes`);
    return d;
  });
  const dataLen = datas.reduce((n, d) => n + d.length, 0);
  const header = Buffer.alloc(12 + 8 + fmt.length + 8);
  header.write("RIFF", 0, "ascii");
  header.writeUInt32LE(4 + 8 + fmt.length + 8 + dataLen, 4);
  header.write("WAVE", 8, "ascii");
  header.write("fmt ", 12, "ascii");
  header.writeUInt32LE(fmt.length, 16);
  fmt.copy(header, 20);
  header.write("data", 20 + fmt.length, "ascii");
  header.writeUInt32LE(dataLen, 24 + fmt.length);
  return Buffer.concat([header, ...datas]);
}
