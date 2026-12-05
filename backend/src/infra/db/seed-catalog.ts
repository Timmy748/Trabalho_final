import { access, copyFile, mkdir, readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  createVideoTranscoderAdapter,
  parseHlsDurationSeconds,
} from '../../adapters/video-transcoder.ts';
import type { CategoriesRepository } from '../../modules/categories/repository.ts';
import type { CoursesRepository } from '../../modules/courses/repository.ts';
import type { ContentBlockDto } from '../../modules/lessons/dtos.ts';
import type { LessonsRepository } from '../../modules/lessons/repository.ts';
import type { ModulesRepository } from '../../modules/modules/repository.ts';
import type { PlansRepository } from '../../modules/plans/repository.ts';
import { nowSaoPauloIso } from '../../shared/time.ts';
import type { UoWTransactionMode } from './uow.ts';

export interface SeedCatalogVideoOptions {
  readonly storagePath: string;
  readonly ffmpegPath: string;
  readonly ffprobePath: string;
}

export interface SeedCatalogResult {
  readonly seeded: boolean;
  readonly plansCount: number;
  readonly categoriesCount: number;
  readonly coursesCount: number;
  readonly modulesCount: number;
  readonly lessonsCount: number;
}

export interface SeedCatalogRepos {
  readonly plans: PlansRepository;
  readonly categories: CategoriesRepository;
  readonly courses: CoursesRepository;
  readonly modules: ModulesRepository;
  readonly lessons: LessonsRepository;
}

export type SeedCatalogUnitOfWork = <TResult>(
  selectionOrOptions:
    | {
        readonly plans: true;
        readonly categories: true;
        readonly courses: true;
        readonly modules: true;
        readonly lessons: true;
      }
    | {
        readonly repos: {
          readonly plans: true;
          readonly categories: true;
          readonly courses: true;
          readonly modules: true;
          readonly lessons: true;
        };
        readonly mode?: UoWTransactionMode;
      },
  callback: (repos: SeedCatalogRepos) => Promise<TResult> | TResult,
) => Promise<TResult>;

interface SeedPlanSpec {
  readonly name: string;
  readonly value: number;
}

interface SeedLessonSpec {
  readonly title: string;
  readonly slug: string;
  readonly description: string;
  readonly difficulty: string;
  readonly readingDuration: number;
  readonly isFree: boolean;
  readonly order: number;
  readonly contentBlocks: readonly ContentBlockDto[];
}

interface SeedModuleSpec {
  readonly title: string;
  readonly order: number;
  readonly lessons: readonly SeedLessonSpec[];
}

interface SeedCourseSpec {
  readonly name: string;
  readonly slug: string;
  readonly description: string;
  readonly categoryNames: readonly string[];
  readonly modules: readonly SeedModuleSpec[];
}

const SEED_PLANS: readonly SeedPlanSpec[] = Object.freeze([
  Object.freeze({ name: 'Basico', value: 497.99 }),
  Object.freeze({ name: 'Vitalício', value: 1997.99 }),
  Object.freeze({ name: 'Intermediario', value: 997.99 }),
]);

const SEED_CATEGORIES: readonly string[] = Object.freeze(['front end', 'web', 'design']);

const SEED_COURSES: readonly SeedCourseSpec[] = Object.freeze([
  Object.freeze({
    name: 'Formação Front End & Web Design',
    slug: 'formacao-front-end-web-design',
    description:
      'Domine HTML5 semântico, CSS3 moderno, layouts responsivos, design systems e JavaScript funcional para construir interfaces web profissionais.',
    categoryNames: Object.freeze(['front end', 'web', 'design']),
    modules: Object.freeze([
      Object.freeze({
        title: 'Fundamentos da Web Moderna',
        order: 1,
        lessons: Object.freeze([
          Object.freeze({
            title: 'Estrutura Semântica e Acessibilidade com HTML5',
            slug: 'estrutura-semantica-html5',
            description:
              'Entenda como elementos semânticos fortalecem acessibilidade, leitores de tela, SEO e manutenção de aplicações web.',
            difficulty: 'fácil',
            readingDuration: 6,
            isFree: true,
            order: 1,
            contentBlocks: Object.freeze([
              Object.freeze({
                title: 'Por que semântica importa',
                body: 'Tags como header, nav, main, article e section comunicam o papel estrutural do conteúdo ao navegador e a tecnologias assistivas, reduzindo dependência de atributos ARIA redundantes.',
                cite: 'W3C HTML Living Standard — Landmarks & Document Structure',
              }),
              Object.freeze({
                title: 'Hierarquia de cabeçalhos e foco por teclado',
                body: 'Mantenha apenas um h1 principal por página e avance níveis de título sequencialmente. Elementos interativos nativos como button e a garantem navegação por teclado sem scripts extras.',
                cite: 'MDN Web Docs — Accessibility Best Practices',
              }),
            ]),
          }),
          Object.freeze({
            title: 'Box Model, Flexbox e Alinhamento Responsivo',
            slug: 'box-model-flexbox-responsivo',
            description:
              'Domine espaçamentos, box-sizing, eixos principal e transversal e composição de componentes responsivos.',
            difficulty: 'fácil',
            readingDuration: 8,
            isFree: true,
            order: 2,
            contentBlocks: Object.freeze([
              Object.freeze({
                title: 'Previsibilidade com border-box',
                body: 'Configurar box-sizing: border-box inclui padding e borda dentro da largura declarada, evitando que cartões e colunas quebrem alinhamentos ao adicionar preenchimento interno.',
                cite: 'CSS Box Sizing Module Level 3',
              }),
              Object.freeze({
                title: 'Fluxo flexível com gap e wrap',
                body: 'Combine flex-wrap: wrap com gap e flex-basis para criar fileiras de cards que se reorganizam organicamente entre desktop e dispositivos móveis sem media queries excessivas.',
                cite: 'CSS Flexible Box Layout Specification',
              }),
            ]),
          }),
        ]),
      }),
      Object.freeze({
        title: 'Arquitetura de Interfaces e Estado',
        order: 2,
        lessons: Object.freeze([
          Object.freeze({
            title: 'CSS Grid, Variáveis e Tokens de Tema',
            slug: 'css-grid-variaveis-tokens',
            description:
              'Organize grades bidimensionais combinadas com custom properties para escalar temas visuais consistentes.',
            difficulty: 'intermediário',
            readingDuration: 10,
            isFree: false,
            order: 1,
            contentBlocks: Object.freeze([
              Object.freeze({
                title: 'Grades adaptativas com minmax e auto-fit',
                body: 'A expressão repeat(auto-fit, minmax(280px, 1fr)) distribui colunas proporcionais automaticamente de acordo com o espaço disponível no contêiner.',
                cite: 'CSS Grid Layout Module Level 2',
              }),
              Object.freeze({
                title: 'Custom properties em cascata',
                body: 'Declare tokens primitivos em :root e mapeie tokens semânticos por superfície para alternar estados visuais mantendo contraste adequado.',
                cite: 'Design Tokens Community Group Format',
              }),
            ]),
          }),
          Object.freeze({
            title: 'Renderização, Estado Reativo e Performance no DOM',
            slug: 'renderizacao-estado-performance-dom',
            description:
              'Otimize atualizações de interface, reduza reflows e gerencie estado previsível no navegador.',
            difficulty: 'difícil',
            readingDuration: 12,
            isFree: false,
            order: 2,
            contentBlocks: Object.freeze([
              Object.freeze({
                title: 'Separação entre leitura e escrita de layout',
                body: 'Intercalar leituras geométricas como offsetHeight com mutações de estilo dispara layout thrashing. Agrupe leituras antes de aplicar atualizações em lote.',
                cite: 'web.dev — Rendering Performance & Critical Path',
              }),
              Object.freeze({
                title: 'Fluxo unidirecional de dados',
                body: 'Tratar o estado da aplicação como fonte imutável de verdade torna transições de carregamento, erro e sucesso auditáveis e fáceis de testar.',
                cite: 'Clean Front-End Architecture Patterns',
              }),
            ]),
          }),
        ]),
      }),
    ]),
  }),
  Object.freeze({
    name: 'UI Design & Sistemas de Tokens',
    slug: 'ui-design-sistemas-tokens',
    description:
      'Aprenda tipografia, hierarquia visual, contraste acessível, grids e arquitetura de design tokens escaláveis do Figma ao CSS.',
    categoryNames: Object.freeze(['design', 'web']),
    modules: Object.freeze([
      Object.freeze({
        title: 'Princípios Visuais e Design Tokens',
        order: 1,
        lessons: Object.freeze([
          Object.freeze({
            title: 'Tipografia, Contraste e Ritmo Vertical',
            slug: 'tipografia-contraste-ritmo-vertical',
            description:
              'Aplique escalas tipográficas, contraste WCAG AA e espaçamentos proporcionais em interfaces digitais.',
            difficulty: 'fácil',
            readingDuration: 7,
            isFree: true,
            order: 1,
            contentBlocks: Object.freeze([
              Object.freeze({
                title: 'Escala modular e legibilidade',
                body: 'Definir uma razão consistente entre títulos, subtítulos e corpo de texto estabelece hierarquia imediata sem depender apenas de cores fortes.',
                cite: 'WCAG 2.2 — Contrast & Text Spacing Guidelines',
              }),
            ]),
          }),
          Object.freeze({
            title: 'Do Figma ao CSS: Mapeando Tokens Semânticos',
            slug: 'figma-ao-css-tokens-semanticos',
            description:
              'Converta estilos de cor, tipografia, raios e elevações em tokens reutilizáveis entre design e front-end.',
            difficulty: 'intermediário',
            readingDuration: 9,
            isFree: false,
            order: 2,
            contentBlocks: Object.freeze([
              Object.freeze({
                title: 'Camadas de abstração de tokens',
                body: 'Separe tokens de referência (paleta bruta) de tokens semânticos (surface-primary, text-muted) para permitir evolução visual sem refatorar cada componente.',
                cite: 'Figma Variables & Multi-Brand Design Systems',
              }),
            ]),
          }),
        ]),
      }),
    ]),
  }),
  Object.freeze({
    name: 'TypeScript Funcional na Prática',
    slug: 'typescript-funcional-pratica',
    description:
      'Construa aplicações front-end e APIs robustas com tipagem estrita, imutabilidade, composição de funções e validação segura.',
    categoryNames: Object.freeze(['front end', 'web']),
    modules: Object.freeze([
      Object.freeze({
        title: 'Tipos Estritos e Composição',
        order: 1,
        lessons: Object.freeze([
          Object.freeze({
            title: 'Imutabilidade, Readonly e Modelagem de Domínio',
            slug: 'imutabilidade-readonly-modelagem-dominio',
            description:
              'Modele estados inválidos como impossíveis utilizando uniões discriminadas e estruturas imutáveis.',
            difficulty: 'fácil',
            readingDuration: 8,
            isFree: true,
            order: 1,
            contentBlocks: Object.freeze([
              Object.freeze({
                title: 'Uniões discriminadas para estados assíncronos',
                body: 'Em vez de combinar booleanos independentes como isLoading e hasError, represente cada fase como um variante explícito verificado exaustivamente pelo compilador.',
                cite: 'TypeScript Handbook — Narrowing & Discriminated Unions',
              }),
            ]),
          }),
          Object.freeze({
            title: 'Pipelines Assíncronos e Tratamento Explícito de Erros',
            slug: 'pipelines-assincronos-tratamento-erros',
            description:
              'Componha fluxos de dados previsíveis com tipagem segura do servidor ao cliente.',
            difficulty: 'intermediário',
            readingDuration: 11,
            isFree: false,
            order: 2,
            contentBlocks: Object.freeze([
              Object.freeze({
                title: 'Validação na fronteira da aplicação',
                body: 'Valide payloads externos antes que entrem no domínio central, convertendo respostas desconhecidas em contratos tipados e imutáveis.',
                cite: 'Parse, Don’t Validate — Type-Driven Design',
              }),
            ]),
          }),
        ]),
      }),
    ]),
  }),
]);

const EMPTY_RESULT: SeedCatalogResult = Object.freeze({
  seeded: false,
  plansCount: 0,
  categoriesCount: 0,
  coursesCount: 0,
  modulesCount: 0,
  lessonsCount: 0,
});

const isCatalogAlreadyPopulated = (repos: SeedCatalogRepos): boolean =>
  repos.plans.listPlans().length > 0 || repos.courses.hasAnyCourses();

const ensureSeedCategories = (
  categoriesRepo: CategoriesRepository,
  nowIso: string,
): { readonly byName: ReadonlyMap<string, number>; readonly createdCount: number } => {
  const existing = categoriesRepo.listCategories();
  const initialMap = new Map<string, number>(
    existing.map((category) => [category.name.toLowerCase(), category.id] as const),
  );

  const result = SEED_CATEGORIES.reduce<{
    readonly map: ReadonlyMap<string, number>;
    readonly createdCount: number;
  }>(
    (acc, categoryName) => {
      const key = categoryName.toLowerCase();
      if (acc.map.has(key)) {
        return acc;
      }
      const created = categoriesRepo.createCategory(categoryName, nowIso);
      const nextMap = new Map(acc.map);
      nextMap.set(key, created.id);
      return {
        map: nextMap,
        createdCount: acc.createdCount + 1,
      };
    },
    { map: initialMap, createdCount: 0 },
  );

  return Object.freeze({
    byName: result.map,
    createdCount: result.createdCount,
  });
};

const SEED_LESSON_SLUGS: readonly string[] = Object.freeze(
  SEED_COURSES.flatMap((courseSpec) =>
    courseSpec.modules.flatMap((modSpec) => modSpec.lessons.map((lessonSpec) => lessonSpec.slug)),
  ),
);

const fileExists = async (targetPath: string): Promise<boolean> => {
  try {
    await access(targetPath);
    return true;
  } catch {
    return false;
  }
};

const ensureCachedPexelsHls = async (
  seedMp4Path: string,
  cacheDir: string,
  options: SeedCatalogVideoOptions,
): Promise<number> => {
  const masterPath = join(cacheDir, 'master.m3u8');
  const variantPath = join(cacheDir, '720p.m3u8');

  if ((await fileExists(masterPath)) && (await fileExists(variantPath))) {
    const content = await readFile(variantPath, 'utf8');
    return parseHlsDurationSeconds(content);
  }

  const transcoder = createVideoTranscoderAdapter({
    ffmpegPath: options.ffmpegPath,
    ffprobePath: options.ffprobePath,
  });
  const result = await transcoder.transcodeToHls({
    inputPath: seedMp4Path,
    outputDir: cacheDir,
  });
  return result.durationSeconds;
};

const seedLessonVideosIfConfigured = async (
  withUoW: SeedCatalogUnitOfWork,
  options: SeedCatalogVideoOptions | undefined,
  nowIso: string,
): Promise<void> => {
  if (options === undefined) {
    return;
  }

  const seedMp4Path = join(options.storagePath, 'seed', 'pexels-sample.mp4');
  if (!(await fileExists(seedMp4Path))) {
    return;
  }

  const seededLessons = await withUoW(
    {
      repos: {
        plans: true,
        categories: true,
        courses: true,
        modules: true,
        lessons: true,
      },
      mode: 'read',
    },
    (repos) =>
      SEED_LESSON_SLUGS.flatMap((slug) => {
        const found = repos.lessons.findBySlugWithCourse(slug);
        return found !== null ? [found] : [];
      }),
  );

  if (seededLessons.length === 0) {
    return;
  }

  const lessonChecks = await Promise.all(
    seededLessons.map(async (lesson) => {
      const playlistPath = join(options.storagePath, 'videos', String(lesson.id), 'master.m3u8');
      const hasFiles = await fileExists(playlistPath);
      const needsVideo = lesson.videoStatus !== 'ready' || !hasFiles;
      return { lesson, needsVideo };
    }),
  );

  const pendingLessons = lessonChecks
    .filter((item) => item.needsVideo)
    .map((item) => item.lesson);

  if (pendingLessons.length === 0) {
    return;
  }

  const cacheDir = join(options.storagePath, 'seed', 'hls-cache');
  const durationSeconds = await ensureCachedPexelsHls(seedMp4Path, cacheDir, options);
  const cachedFiles = await readdir(cacheDir);

  await Promise.all(
    pendingLessons.map(async (lesson) => {
      const targetDir = join(options.storagePath, 'videos', String(lesson.id));
      await mkdir(targetDir, { recursive: true });
      await Promise.all(
        cachedFiles.map((fileName) => copyFile(join(cacheDir, fileName), join(targetDir, fileName))),
      );
    }),
  );

  await withUoW(
    {
      repos: {
        plans: true,
        categories: true,
        courses: true,
        modules: true,
        lessons: true,
      },
      mode: 'immediate',
    },
    (repos) => {
      pendingLessons.forEach((lesson) => {
        repos.lessons.setVideoReady(lesson.id, durationSeconds, nowIso);
      });
    },
  );
};

export const seedCatalogIfEmpty = async (
  withUoW: SeedCatalogUnitOfWork,
  now: () => Date = (): Date => new Date(),
  videoOptions?: SeedCatalogVideoOptions,
): Promise<SeedCatalogResult> => {
  const alreadyPopulated = await withUoW(
    {
      repos: {
        plans: true,
        categories: true,
        courses: true,
        modules: true,
        lessons: true,
      },
      mode: 'read',
    },
    (repos) => isCatalogAlreadyPopulated(repos),
  );

  const nowIso = nowSaoPauloIso(now());

  if (alreadyPopulated) {
    await seedLessonVideosIfConfigured(withUoW, videoOptions, nowIso);
    return EMPTY_RESULT;
  }

  const seedResult = await withUoW(
    {
      repos: {
        plans: true,
        categories: true,
        courses: true,
        modules: true,
        lessons: true,
      },
      mode: 'immediate',
    },
    (repos) => {
      if (isCatalogAlreadyPopulated(repos)) {
        return EMPTY_RESULT;
      }

      const createdPlans = SEED_PLANS.map((planSpec) =>
        repos.plans.createPlan({
          name: planSpec.name,
          value: planSpec.value,
          nowIso,
        }),
      );

      const categoriesResult = ensureSeedCategories(repos.categories, nowIso);

      const courseSeedCounters = SEED_COURSES.reduce<{
        readonly courseIds: readonly number[];
        readonly modulesCount: number;
        readonly lessonsCount: number;
      }>(
        (acc, courseSpec) => {
          const categoryIds = courseSpec.categoryNames.flatMap((name) => {
            const foundId = categoriesResult.byName.get(name.toLowerCase());
            return foundId !== undefined ? [foundId] : [];
          });

          const courseResult = repos.courses.createCourse({
            name: courseSpec.name,
            slug: courseSpec.slug,
            description: courseSpec.description,
            thumbnailUrl: null,
            categoryIds,
            nowIso,
          });

          if (!courseResult.ok) {
            throw new Error(`Failed to seed course "${courseSpec.slug}": ${courseResult.reason}`);
          }

          const courseCounters = courseSpec.modules.reduce<{
            readonly modulesCount: number;
            readonly lessonsCount: number;
          }>(
            (modAcc, moduleSpec) => {
              const createdModule = repos.modules.createModule({
                courseId: courseResult.course.id,
                title: moduleSpec.title,
                order: moduleSpec.order,
                nowIso,
              });

              moduleSpec.lessons.forEach((lessonSpec) => {
                repos.lessons.createLesson(
                  {
                    moduleId: createdModule.id,
                    title: lessonSpec.title,
                    slug: lessonSpec.slug,
                    description: lessonSpec.description,
                    difficulty: lessonSpec.difficulty,
                    contentBlocks: lessonSpec.contentBlocks,
                    readingDuration: lessonSpec.readingDuration,
                    isFree: lessonSpec.isFree,
                    published: true,
                    order: lessonSpec.order,
                  },
                  nowIso,
                );
              });

              return {
                modulesCount: modAcc.modulesCount + 1,
                lessonsCount: modAcc.lessonsCount + moduleSpec.lessons.length,
              };
            },
            { modulesCount: 0, lessonsCount: 0 },
          );

          return {
            courseIds: [...acc.courseIds, courseResult.course.id],
            modulesCount: acc.modulesCount + courseCounters.modulesCount,
            lessonsCount: acc.lessonsCount + courseCounters.lessonsCount,
          };
        },
        { courseIds: [], modulesCount: 0, lessonsCount: 0 },
      );

      createdPlans.forEach((plan) => {
        const linkResult = repos.plans.linkCourses(plan.id, courseSeedCounters.courseIds);
        if (!linkResult.ok) {
          throw new Error(`Failed to link seeded courses to plan "${plan.name}": ${linkResult.reason}`);
        }
      });

      return Object.freeze({
        seeded: true,
        plansCount: createdPlans.length,
        categoriesCount: categoriesResult.createdCount,
        coursesCount: courseSeedCounters.courseIds.length,
        modulesCount: courseSeedCounters.modulesCount,
        lessonsCount: courseSeedCounters.lessonsCount,
      });
    },
  );

  await seedLessonVideosIfConfigured(withUoW, videoOptions, nowIso);
  return seedResult;
};
