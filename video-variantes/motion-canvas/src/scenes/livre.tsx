// Livre animé version Motion Canvas : « carnet de voyage ».
// Chaque illustration est une carte qui arrive en vol et repart comme une page,
// le trajet du train se trace en bas au rythme de la narration, et les mots
// s'allument un par un (horodatage Whisper de video-remotion/src/demo/words.json).
import { blur, brightness, Circle, Img, Layout, Line, makeScene2D, Rect, Txt } from "@motion-canvas/2d";
import {
  all,
  createRef,
  createRefArray,
  easeInCubic,
  easeOutBack,
  easeOutCubic,
  linear,
  waitFor,
  type ThreadGenerator,
} from "@motion-canvas/core";
import s0 from "../assets/s0.jpg";
import s1 from "../assets/s1.jpg";
import s2 from "../assets/s2.jpg";
import timing from "../timing.json";

const IMAGES = [s0, s1, s2];
const GOLD = "#e9c27a";
const PAPER = "#fbf3e4";
const FONT = "Georgia";
const MAX_WORDS = 7;
const ROUTE_Y = 470;
const ROUTE_X = 760;

type Word = { text: string; startMs: number; endMs: number };

/** Une phrase par page, coupée en parts égales (même règle que Remotion). */
function pagesOf(words: Word[]): Word[][] {
  const sentences: Word[][] = [];
  words.forEach((w, i) => {
    if (i === 0 || /[.!?;:]$/.test(words[i - 1].text)) sentences.push([]);
    sentences[sentences.length - 1].push(w);
  });
  return sentences.flatMap((s) => {
    const parts = Math.ceil(s.length / MAX_WORDS);
    const size = Math.ceil(s.length / parts);
    return Array.from({ length: parts }, (_, k) => s.slice(k * size, (k + 1) * size));
  });
}

export default makeScene2D(function* (view) {
  view.fill("#0d0b10");

  // Décor : fond flou de la scène en cours, trajet du train, point qui avance.
  const backdrop = createRef<Img>();
  const route = createRef<Line>();
  const train = createRef<Circle>();
  view.add(
    <>
      <Img ref={backdrop} src={IMAGES[0]} width={2300} opacity={0} filters={[blur(40), brightness(0.35)]} />
      <Line
        ref={route}
        points={[[-ROUTE_X, ROUTE_Y], [-ROUTE_X / 3, ROUTE_Y - 20], [ROUTE_X / 3, ROUTE_Y + 10], [ROUTE_X, ROUTE_Y - 10]]}
        radius={200}
        stroke={GOLD}
        lineWidth={4}
        lineDash={[18, 14]}
        end={0}
        opacity={0.8}
      />
      <Circle ref={train} size={22} fill={GOLD} x={-ROUTE_X} y={ROUTE_Y} opacity={0} shadowColor={GOLD} shadowBlur={30} />
    </>,
  );

  yield* titleCard(view, timing.title);

  const scenes = timing.scenes;
  for (let i = 0; i < scenes.length; i++) {
    yield* storyCard(view, i, scenes[i], backdrop, route, train, (i + 1) / scenes.length);
  }

  yield* endCard(view, timing.end, backdrop);
});

function* titleCard(view: any, duration: number): ThreadGenerator {
  const label = createRef<Txt>();
  const letters = createRefArray<Txt>();
  const book = createRef<Txt>();
  const title = "Le dernier wagon";
  view.add(
    <Layout direction="column" alignItems="center" gap={30} layout>
      <Txt ref={label} text="CHAPITRE 1" fontFamily={FONT} fontSize={34} letterSpacing={16} fill={GOLD} opacity={0} />
      <Layout direction="row" layout>
        {[...title].map((ch) => (
          <Txt ref={letters} text={ch === " " ? " " : ch} fontFamily={FONT} fontWeight={700} fontSize={130} fill={PAPER} opacity={0} />
        ))}
      </Layout>
      <Txt ref={book} text="Le train de Saint-Louis" fontFamily={FONT} fontStyle="italic" fontSize={44} fill={PAPER} opacity={0} />
    </Layout>,
  );
  yield* label().opacity(1, 0.6);
  // Les lettres tombent une à une avec un rebond.
  yield* all(
    ...letters.map((l, k) =>
      (function* () {
        yield* waitFor(k * 0.05);
        l.position.y(-80);
        yield* all(l.opacity(1, 0.35), l.position.y(0, 0.6, easeOutBack));
      })(),
    ),
  );
  yield* book().opacity(0.8, 0.5);
  // Le carton dure exactement `duration` : la voix de la scène 1 est calée dessus.
  const lettersTime = (letters.length - 1) * 0.05 + 0.6;
  yield* waitFor(Math.max(0, duration - 0.6 - lettersTime - 0.5 - 0.5));
  const group = label().parent();
  yield* group.opacity(0, 0.5);
  group.remove();
}

function* storyCard(
  view: any,
  i: number,
  scene: { start: number; len: number; lead: number; words: Word[] },
  backdrop: () => Img,
  route: () => Line,
  train: () => Circle,
  progress: number,
): ThreadGenerator {
  const card = createRef<Rect>();
  const img = createRef<Img>();
  const caption = createRef<Layout>();
  const side = i % 2 === 0 ? 1 : -1;
  view.add(
    <Rect
      ref={card}
      width={1280}
      height={720}
      y={-70}
      radius={20}
      clip
      fill="#000"
      shadowColor="#000c"
      shadowBlur={80}
      shadowOffsetY={30}
      x={side * 1600}
      rotation={side * 12}
    >
      <Img ref={img} src={IMAGES[i]} width={1480} scale={1.0} />
    </Rect>,
  );
  view.add(<Layout ref={caption} layout direction="column" alignItems="center" y={360} width={1500} />);

  backdrop().src(IMAGES[i]);
  const exit = 0.5;
  const body = scene.len - exit;

  // Entrée de la carte en vol + changement de fond.
  const enter = all(
    card().position.x(0, 0.7, easeOutCubic),
    card().rotation(side * -2, 0.7, easeOutCubic),
    backdrop().opacity(1, 0.7),
    train().opacity(1, 0.4),
  );
  const camera = all(
    img().scale(1.14, body, linear),
    img().position.x(side * -60, body, linear),
  );
  const travel = all(
    route().end(progress, body, linear),
    train().position(route().getPointAtPercentage(progress).position, body, linear),
  );

  yield* all(enter, camera, travel, captions(caption, scene));
  // Sortie : la carte s'envole comme une page tournée.
  yield* all(
    card().position.x(-side * 1700, exit, easeInCubic),
    card().rotation(-side * 14, exit, easeInCubic),
  );
  card().remove();
  caption().remove();
}

/** Mot à mot : chaque page apparaît, le mot dit s'allume en or puis reste blanc. */
function* captions(caption: () => Layout, scene: { lead: number; words: Word[] }): ThreadGenerator {
  let clock = 0;
  for (const page of pagesOf(scene.words)) {
    const refs = createRefArray<Txt>();
    const row = (
      <Layout layout direction="row" wrap="wrap" justifyContent="center" gap={28} opacity={0}>
        {page.map((w) => (
          <Txt ref={refs} text={w.text} fontFamily={FONT} fontWeight={700} fontSize={58} fill="#ffffff55" shadowColor="#000" shadowBlur={20} />
        ))}
      </Layout>
    ) as Layout;
    caption().add(row);
    for (let k = 0; k < page.length; k++) {
      const at = scene.lead + page[k].startMs / 1000;
      if (at > clock) {
        yield* waitFor(at - clock);
        clock = at;
      }
      if (k === 0) row.opacity(1);
      refs[k].fill(GOLD);
      refs[k].scale(1.08);
      if (k > 0) {
        refs[k - 1].fill(PAPER);
        refs[k - 1].scale(1);
      }
    }
    const done = scene.lead + page[page.length - 1].endMs / 1000;
    if (done > clock) {
      yield* waitFor(done - clock);
      clock = done;
    }
    refs[page.length - 1].fill(PAPER);
    refs[page.length - 1].scale(1);
    yield* row.opacity(0, 0.2);
    clock += 0.2;
    row.remove();
  }
}

function* endCard(view: any, duration: number, backdrop: () => Img): ThreadGenerator {
  const head = createRef<Txt>();
  const tease = createRef<Txt>();
  const sign = createRef<Txt>();
  view.add(
    <Layout layout direction="column" alignItems="center" gap={34}>
      <Txt ref={head} text="Fin du chapitre 1" fontFamily={FONT} fontWeight={700} fontSize={110} fill={PAPER} opacity={0} />
      <Txt ref={tease} text="" fontFamily={FONT} fontStyle="italic" fontSize={64} fill={GOLD} />
      <Txt ref={sign} text="LE TRAIN DE SAINT-LOUIS · BOOKAUTOMATOR" fontFamily={FONT} fontSize={30} letterSpacing={8} fill="#fbf3e499" opacity={0} />
    </Layout>,
  );
  yield* all(head().opacity(1, 0.7), head().position.y(-20, 0.7, easeOutCubic), backdrop().opacity(0.6, 0.7));
  yield* tease().text("À suivre…", 0.9, linear);
  yield* sign().opacity(1, 0.5);
  yield* waitFor(Math.max(0, duration - 2.1));
}
