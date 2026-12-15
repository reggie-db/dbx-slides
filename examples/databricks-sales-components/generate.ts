// Generates new repository fixtures only. Existing decks are edited through native actions.
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { format, resolveConfig } from 'prettier';
import { validateDocument } from '../../packages/schema/src/validate.ts';
import { componentDocument, DBX_TOOLS_BRAND } from './components.ts';
import catalog from './catalog.json' with { type: 'json' };
import { COMPONENT_SKILL_URL, componentCard, componentIndex, componentSlots } from './resources.ts';
import { editorialCards, editorialIndex, editorialResources } from './editorial-resources.ts';

const root = fileURLToPath(new URL('./', import.meta.url));
const formatOptions = (await resolveConfig(root)) ?? {};
const document = componentDocument();
const result = validateDocument(document);
if (!result.ok || result.issues.length) {
  throw new Error(`Invalid component fixtures: ${JSON.stringify(result.issues)}`);
}

async function json(path: string | URL, value: unknown): Promise<void> {
  const target = typeof path === 'string' ? `${root}${path}` : fileURLToPath(path);
  await writeFile(
    target,
    await format(JSON.stringify(value), { ...formatOptions, filepath: target }),
  );
}

await mkdir(`${root}deck/slides`, { recursive: true });
await mkdir(`${root}brands`, { recursive: true });
for (const path of [
  'assets/slides/',
  'assets/brands/',
  'references/components/',
  'references/editorial/',
]) {
  await mkdir(new URL(path, COMPONENT_SKILL_URL), { recursive: true });
}
await json(new URL('references/catalog.json', COMPONENT_SKILL_URL), componentIndex());
await json(new URL('references/editorial/index.json', COMPONENT_SKILL_URL), editorialIndex());
for (const { slide } of editorialResources()) {
  await json(new URL(`assets/slides/${slide.id}.json`, COMPONENT_SKILL_URL), slide);
}
for (const card of editorialCards()) {
  await json(new URL(`references/editorial/${card.id}.json`, COMPONENT_SKILL_URL), card);
}
await json('deck/deck.json', document.deck);
for (const slide of Object.values(document.slides)) {
  await json(`deck/slides/${slide.id}.json`, slide);
  await json(new URL(`assets/slides/${slide.id}.json`, COMPONENT_SKILL_URL), slide);
  await json(
    new URL(`references/components/${slide.id}.json`, COMPONENT_SKILL_URL),
    componentCard(slide),
  );
}
await json('brands/dbx-tools.json', DBX_TOOLS_BRAND);
await json(new URL('assets/brands/dbx-tools.json', COMPONENT_SKILL_URL), DBX_TOOLS_BRAND);
await json(
  'slots.json',
  Object.fromEntries(
    Object.values(document.slides).map((slide) => [slide.id, componentSlots(slide)]),
  ),
);
const sourceLink = (ref: string): string => {
  const [id] = ref.split(':');
  return `[${ref}](sources/${id}.md#key-evidence)`;
};
const catalogMarkdown = `# Ranked sales components

Generated from [catalog.json](../../../examples/databricks-sales-components/catalog.json).
Regenerate with \`bun examples/databricks-sales-components/generate.ts\`.

## Interpretation

Scores are editorial priorities, not measured sales performance. Each criterion is scored 1 to 5:
sales utility (${catalog.weights.salesUtility}%), repeat use (${catalog.weights.reuse}%),
ROI clarity (${catalog.weights.roiClarity}%), design specificity
(${catalog.weights.designSpecificity}%), and theme portability
(${catalog.weights.themePortability}%). The total is the weighted sum divided by five.
Design specificity evaluates a concrete visual mechanism, not whether an LLM authored a slide.
Ties prefer direct supplied originals, then derivative kit examples, then scratch adaptations.
Official provenance takes priority when choosing the source of a family; it does not make a
decorative cover more useful than a decision aid.

\`direct\` means the structural pattern appears in a supplied original deck.
\`kit\` means it comes from a derivative HTML kit in the official-priority source directory.
\`scratch\` means the distinctive composition comes from the scratch decks.
These are design provenance labels, not permission to repeat source claims.

## Ranked library

Criterion order: utility / reuse / ROI / specificity / portability.

| Rank | Component | Score | Criteria | Source tier | Use |
| ---: | --- | ---: | --- | --- | --- |
${catalog.components.map((c) => `| ${c.rank} | [${c.name}](../../../examples/databricks-sales-components/deck/slides/${c.id}.json) | ${c.score} | ${Object.values(c.scores).join('/')} | ${c.provenance} | ${c.useWhen} |`).join('\n')}

## Source and deduplication map

Names in the alias column are merged into the component on that row. Variants do not become
separate ranked components merely because color, orientation, customer, or title changed.
Retained distinctions and excluded material are in [source coverage](coverage.md#deduplication).

| Component ID | Merged aliases | Source locations | Use constraint |
| --- | --- | --- | --- |
${catalog.components.map((c) => `| \`${c.id}\` | ${c.aliases.join(', ')} | ${c.sources.map(sourceLink).join('; ')} | ${c.caution} |`).join('\n')}

## Reuse

Read the [artifact guide](../../../examples/databricks-sales-components/README.md), then
provide an agent the [authoring procedure](../../../examples/databricks-sales-components/AGENT-GUIDE.md)
and the selected slide JSON. Do not give it the private source decks as a content corpus.
The [verification record](verification.md) distinguishes schema, rendering, and visual coverage.
`;
await writeFile(
  new URL('../../docs/research/databricks-sales-components/catalog.md', import.meta.url),
  await format(catalogMarkdown, { ...formatOptions, parser: 'markdown' }),
);
console.log(
  `Wrote ${Object.keys(document.slides).length} native components, one kit, slot map and ranked reference.`,
);
