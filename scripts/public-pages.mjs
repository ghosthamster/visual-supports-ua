// Writes one HTML file per public page, plus sitemap.xml, after `ng build`.
//
// The app is a single page: without this step every address returns the same index.html, whose
// title and canonical link name the home page. Search engines then see copies of the home page
// until they run the JavaScript, and link previews (messengers never run it) always show the home
// page. Cloudflare serves /stories from stories.html and /sets/emotions from sets/emotions.html;
// any other address still gets index.html. Each file is the final index.html with its own title,
// description, canonical link, preview tags, structured data and no-JavaScript text, so the app
// starts exactly as before. The service worker does not cache these files: it answers with
// index.html, which the app then titles itself.
//
// Titles: src/app/core/section-titles.json (the app uses them too), card sets and ready stories,
// boards, scales and communication topics.
// Descriptions: scripts/section-descriptions.json. Runs after preload-chunks (it copies the final
// inline scripts, so the CSP hashes stay valid) and before immutable-headers (see package.json).
//
// Usage: node scripts/public-pages.mjs [outputDir]
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild'; // Comes with @angular/build.

export const DEFAULT_OUTPUT_DIR = 'dist/visual-supports-ua/browser';
export const ORIGIN = 'https://visualhelp.party';
const SITE = 'Візуальні підтримки';
/** Search engines cut longer descriptions. */
export const MAX_DESCRIPTION = 170;
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const json = (file) => JSON.parse(readFileSync(join(root, file), 'utf8'));

export const escapeHtml = (text) =>
  text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/** Joins as many words as fit after `start`, ending with «…» when some are left out. */
export function listWithin(start, words, max = MAX_DESCRIPTION) {
  let text = start;
  for (const [i, word] of words.entries()) {
    const next = `${text}${i ? ', ' : ''}${word}`;
    const last = i === words.length - 1;
    if (next.length + 1 > max) return `${text}…`;
    text = last ? `${next}.` : next;
  }
  return text;
}

/** Cuts a text at a word so that it fits, ending with «…» when it was cut. */
export function shorten(text, max = MAX_DESCRIPTION) {
  if (text.length <= max) return text;
  return `${text.slice(0, max).replace(/[\s,.:;—–-]*\s\S*$/, '')}…`;
}

/** The built-in card sets, stories, boards, scales, topics and the guide, straight from the app's own source files. */
async function builtIns() {
  const { outputFiles } = await build({
    stdin: {
      contents:
        "export * from './card-sets/card-sets.data'; export * from './card-sets/who-is-here'; export * from './card-sets/check-schedule'; export * from './stories/story-templates';" +
        "export * from './library/board-templates.gallery'; export * from './library/ready-boards';" +
        "export * from './scales/scale-templates'; export * from './talk/topics';" +
        "export * from './start/start-guide';",
      resolveDir: join(root, 'src/app/features'),
    },
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'node',
    logLevel: 'error',
  });
  const code = Buffer.from(outputFiles[0].contents).toString('base64');
  return import(`data:text/javascript;base64,${code}`);
}

/** Adds a sentence to a description that has room for it. */
const withMore = (text, more) =>
  text.length + 1 + more.length <= MAX_DESCRIPTION ? `${text} ${more}` : text;
const ADAPT = 'Змініть під дитину, покажіть на екрані або надрукуйте на A4.';

/** Every public page except the home page: `{ path, title, description, text?, items?, parent? }`. */
export async function publicPages() {
  const titles = json('src/app/core/section-titles.json');
  const descriptions = json('scripts/section-descriptions.json');
  const sections = Object.entries(titles).map(([section, title]) => {
    if (!descriptions[section]) throw new Error(`section-descriptions.json has no "${section}"`);
    return { path: `/${section}`, title, description: descriptions[section] };
  });
  const {
    CARD_SETS_PRESETS,
    WHO_IS_HERE,
    WHO_IS_HERE_STEPS,
    CHECK_SCHEDULE,
    CHECK_SCHEDULE_STEPS,
    cardSetCaptions,
    cardSetPageTitle,
    formatCardCountUk,
    STORY_TEMPLATES,
    storyTemplatePageTitle,
    BOARD_TEMPLATES,
    boardTemplateCards,
    boardTemplateLine,
    boardTemplatePageTitle,
    boardTemplateUse,
    SCALE_TEMPLATES,
    scaleTemplatePageTitle,
    TOPICS,
    topicPageTitle,
    guideParagraphs,
  } = await builtIns();
  const section = (path) => sections.find((page) => page.path === path);
  const sets = CARD_SETS_PRESETS.map((preset) => ({
    path: `/sets/${preset.id}`,
    title: cardSetPageTitle(preset),
    description: listWithin(
      `${preset.descriptionUk} ${formatCardCountUk(preset.labels.length)}: `,
      cardSetCaptions(preset),
    ),
    items: cardSetCaptions(preset),
    parent: section('/sets'),
  }));
  sets.push({
    path: `/sets/${WHO_IS_HERE.id}`,
    title: WHO_IS_HERE.pageTitle,
    description: withMore(WHO_IS_HERE.descriptionUk, 'Без введення імен і фото. Друк на A4.'),
    items: WHO_IS_HERE_STEPS,
    parent: section('/sets'),
  });
  sets.push({
    path: `/sets/${CHECK_SCHEDULE.id}`,
    title: CHECK_SCHEDULE.pageTitle,
    description: withMore(CHECK_SCHEDULE.descriptionUk, 'Друк на A4.'),
    items: CHECK_SCHEDULE_STEPS,
    parent: section('/sets'),
  });
  const stories = STORY_TEMPLATES.map((template) => ({
    path: `/stories/ready/${template.id}`,
    title: storyTemplatePageTitle(template),
    description: shorten(
      `${template.summary}. ${template.pages.map((page) => page.text).join(' ')}`,
    ),
    items: template.pages.map((page) => page.text),
    parent: section('/stories'),
  }));
  const boards = BOARD_TEMPLATES.map((template) => {
    const { start, words } = boardTemplateLine(template);
    return {
      path: `/templates/${template.id}`,
      title: boardTemplatePageTitle(template),
      description: withMore(listWithin(start, words), ADAPT),
      text: [boardTemplateUse(template)],
      items: boardTemplateCards(template).map(({ place, label }) =>
        place ? `${place}: ${label}` : label,
      ),
      parent: section('/templates'),
    };
  });
  const scales = SCALE_TEMPLATES.map((template) => ({
    path: `/scales/ready/${template.id}`,
    title: scaleTemplatePageTitle(template),
    description: listWithin(
      `${template.summary} Рівні: `,
      template.levels.map((level) => level.label),
    ),
    items: template.levels.map((level) => `${level.label}. ${level.description} ${level.strategy}`),
    parent: section('/scales'),
  }));
  const topics = TOPICS.map((topic) => ({
    path: `/talk/ready/${topic.id}`,
    title: topicPageTitle(topic),
    description: withMore(
      listWithin(
        `Готова дошка спілкування «${topic.title}» з піктограмами, слів: ${topic.words.length}. На ній: `,
        topic.words,
      ),
      ADAPT,
    ),
    items: topic.words,
    parent: section('/talk'),
  }));
  section('/start').text = guideParagraphs();
  return [...sections, ...sets, ...stories, ...boards, ...scales, ...topics];
}

const link = (page) => `<li><a href="${page.path}">${escapeHtml(page.title)}</a></li>`;
const list = (items) => `<ul>${items.join('')}</ul>`;

function structuredData(page) {
  const crumbs = [{ path: '/', title: SITE }, ...(page.parent ? [page.parent] : []), page];
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': page.items || page.text ? 'LearningResource' : 'WebPage',
        name: page.title,
        description: page.description,
        url: ORIGIN + page.path,
        inLanguage: 'uk',
        isAccessibleForFree: true,
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: crumbs.map((crumb, i) => ({
          '@type': 'ListItem',
          position: i + 1,
          name: crumb.title,
          item: ORIGIN + crumb.path,
        })),
      },
    ],
  };
}

/** Replaces exactly one match, so a changed index.html fails the build instead of going unnoticed. */
function replaceOne(html, pattern, value) {
  const found = html.match(new RegExp(pattern.source, `${pattern.flags}g`))?.length ?? 0;
  if (found !== 1) throw new Error(`index.html: expected one match of ${pattern}, found ${found}`);
  return html.replace(pattern, (...args) => (typeof value === 'function' ? value(args) : value));
}

/** The HTML of one page. `links` are the pages its no-JavaScript text points to. */
export function renderPage(html, page, links) {
  const url = ORIGIN + page.path;
  const fullTitle = `${page.title} — ${SITE}`;
  const meta = {
    'name="description"': page.description,
    'property="og:title"': page.title,
    'property="og:description"': page.description,
    'property="og:url"': url,
    'name="twitter:title"': page.title,
    'name="twitter:description"': page.description,
  };
  let out = replaceOne(html, /<title>[^<]*<\/title>/, `<title>${escapeHtml(fullTitle)}</title>`);
  out = replaceOne(out, /<link rel="canonical"[^>]*>/, `<link rel="canonical" href="${url}">`);
  for (const [key, content] of Object.entries(meta)) {
    out = replaceOne(
      out,
      new RegExp(`<meta ${key}[^>]*>`),
      `<meta ${key} content="${escapeHtml(content)}">`,
    );
  }
  const data = JSON.stringify(structuredData(page)).replace(/</g, '\\u003c');
  out = replaceOne(
    out,
    /(<script type="application\/ld\+json">)[\s\S]*?(<\/script>)/,
    ([, open, close]) => open + data + close,
  );
  return replaceOne(
    out,
    /(<noscript>\s*<h1>)[\s\S]*?(<\/noscript>)/,
    ([, , close]) =>
      `<noscript><h1>${escapeHtml(page.title)}</h1><p>${escapeHtml(page.description)}</p>` +
      (page.text ?? []).map((text) => `<p>${escapeHtml(text)}</p>`).join('') +
      (page.items ? list(page.items.map((item) => `<li>${escapeHtml(item)}</li>`)) : '') +
      '<p>Для роботи застосунку потрібен JavaScript. Увімкніть його в налаштуваннях браузера.</p>' +
      `<p><a href="/">${SITE}</a></p>${list(links.map(link))}${close}`,
  );
}

export function renderSitemap(pages) {
  const urls = ['/', ...pages.map((page) => page.path)];
  return (
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
    urls.map((path) => `  <url><loc>${ORIGIN}${path}</loc></url>\n`).join('') +
    '</urlset>\n'
  );
}

export async function run(dir = DEFAULT_OUTPUT_DIR) {
  const html = readFileSync(join(dir, 'index.html'), 'utf8');
  const pages = await publicPages();
  const sections = pages.filter((page) => !page.parent);
  for (const page of pages) {
    // A list page and the pages under it point to that list's pages; the others to the sections.
    const children = pages.filter((other) => other.parent === (page.parent ?? page));
    const links = children.length ? children : sections;
    const file = join(dir, `${page.path}.html`);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(
      file,
      renderPage(
        html,
        page,
        links.filter((other) => other !== page),
      ),
    );
  }
  writeFileSync(join(dir, 'sitemap.xml'), renderSitemap(pages));
  console.log(`public-pages: wrote ${pages.length} pages and the sitemap.`);
  return pages;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await run(process.argv[2]);
