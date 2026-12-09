// Generates new repository fixtures only. Existing decks are edited through native actions.
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { format, resolveConfig } from 'prettier';
import { blockTextPaths } from '../../packages/schema/src/catalog.ts';
import { slideBlocks } from '../../packages/schema/src/deck.ts';
import { getAt } from '../../packages/schema/src/pointer.ts';
import { validateDocument } from '../../packages/schema/src/validate.ts';
import { componentDocument, DATABRICKS_CORPORATE, DATABRICKS_FIELD } from './components.ts';
import catalog from './catalog.json' with { type: 'json' };

const root = fileURLToPath(new URL('./', import.meta.url));
const formatOptions = (await resolveConfig(root)) ?? {};
const document = componentDocument();
const result = validateDocument(document);
if (!result.ok || result.issues.length) {
  throw new Error(`Invalid component fixtures: ${JSON.stringify(result.issues)}`);
}

async function json(path: string, value: unknown): Promise<void> {
  await writeFile(
    `${root}${path}`,
    await format(JSON.stringify(value), { ...formatOptions, filepath: `${root}${path}` }),
  );
}

await mkdir(`${root}deck/slides`, { recursive: true });
await mkdir(`${root}brands`, { recursive: true });
await json('deck/deck.json', document.deck);
for (const slide of Object.values(document.slides)) {
  await json(`deck/slides/${slide.id}.json`, slide);
}
await json('brands/databricks-corporate.json', DATABRICKS_CORPORATE);
await json('brands/databricks-field.json', DATABRICKS_FIELD);
await json(
  'slots.json',
  Object.fromEntries(
    Object.values(document.slides).map((slide) => [
      slide.id,
      slideBlocks(slide).flatMap(({ block, slot }) =>
        blockTextPaths(block).flatMap((pointer) => {
          const value = getAt(block, pointer);
          return typeof value === 'string' && value.includes('{{')
            ? [{ block: block.id, slot, pointer, text: value }]
            : [];
        }),
      ),
    ]),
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
  `Wrote ${Object.keys(document.slides).length} native components, two kits, slot map and ranked reference.`,
);
