// Côté serveur : diffuse un fichier (vidéo, audio) en flux web, lu au rythme du navigateur.
// `Readable.toWeb` faisait planter le serveur (« Controller is already closed ») quand le lecteur vidéo annulait une
// lecture en cours, ce qu'il fait à chaque déplacement dans la vidéo : ici, l'annulation ferme simplement le fichier.
import { createReadStream } from "node:fs";

export function fileStream(file: string, range?: { start: number; end: number }): ReadableStream<Uint8Array> {
  const node = createReadStream(file, range);
  const chunks = node[Symbol.asyncIterator]();
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const { value, done } = await chunks.next();
        if (done) controller.close();
        else controller.enqueue(new Uint8Array(value as Buffer));
      } catch (e) {
        controller.error(e);
      }
    },
    cancel() { node.destroy(); },
  });
}
