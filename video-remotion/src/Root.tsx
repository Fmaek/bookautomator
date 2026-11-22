import { Composition, Folder } from "remotion";
import demoScenes from "./demo/scenes.json";
import demoWords from "./demo/words.json";
import { calculateLivreAnimeMetadata, FPS, LivreAnime } from "./LivreAnime";

const scenes = demoScenes.map((s, i) => ({ ...s, words: demoWords[i] ?? [] }));

export const RemotionRoot: React.FC = () => {
  return (
    <Folder name="Livre-anime">
      <Composition
        id="LivreAnime-16x9"
        component={LivreAnime}
        durationInFrames={900}
        fps={FPS}
        width={1280}
        height={720}
        defaultProps={{
          chapterLabel: "Chapitre 1",
          chapterTitle: "Le dernier wagon",
          bookTitle: "Le train de Saint-Louis",
          scenes,
        }}
        calculateMetadata={calculateLivreAnimeMetadata}
      />
      <Composition
        id="LivreAnime-9x16"
        component={LivreAnime}
        durationInFrames={900}
        fps={FPS}
        width={720}
        height={1280}
        defaultProps={{
          chapterLabel: "Chapitre 1",
          chapterTitle: "Le dernier wagon",
          bookTitle: "Le train de Saint-Louis",
          scenes,
        }}
        calculateMetadata={calculateLivreAnimeMetadata}
      />
    </Folder>
  );
};
