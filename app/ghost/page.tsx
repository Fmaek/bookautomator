import { redirect } from "next/navigation";

// Ghost Mode est fusionné dans le Studio : un livre inachevé s'ouvre depuis la Bibliothèque
// (« Écrire les chapitres manquants ») et le Studio reprend l'écriture là où elle s'était arrêtée.
export default function GhostModePage() {
  redirect("/library");
}
