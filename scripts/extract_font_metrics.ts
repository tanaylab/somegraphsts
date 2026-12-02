// Extract the metrics of a font into a generated TypeScript module, which the renderer measures texts with. The module
// holds the advance of each covered character the font maps, and the font's standard ligatures (GSUB `liga`) of these
// characters. It also holds the kerning of every pair of these glyphs, stored by classes: the glyphs whose kerning is
// the same against every glyph share a class, so the module holds a small matrix instead of every pair. The module is
// formatted by prettier, like every other source, and is ASCII.
//
// Usage: node scripts/extract_font_metrics.ts <font.ttf> <output.ts>
import { readFileSync, writeFileSync } from "node:fs";
import { basename } from "node:path";

import { formatted, opentype, type OpentypeFont, type OpentypeGsub } from "./typescript_tools.ts";

// The ranges of the covered characters: Basic Latin, Latin-1 Supplement, General Punctuation, and the minus sign.
const CHARACTER_RANGES: readonly (readonly [number, number])[] = [
    [0x20, 0x7e],
    [0xa0, 0xff],
    [0x2000, 0x206f],
    [0x2212, 0x2212],
];

// The GSUB lookup type of ligature substitutions.
const LIGATURE_LOOKUP_TYPE = 4;

// A non-ASCII UTF-16 code unit.
const NON_ASCII = /[\u0080-\uffff]/;

// A glyph of the metrics: a character, or a ligature by the characters it replaces.
interface Glyph {
    text: string;
    index: number;
}

// The covered characters which the font maps, with their glyphs.
function mapped_characters(font: OpentypeFont): Glyph[] {
    const characters: Glyph[] = [];
    for (const [first, last] of CHARACTER_RANGES) {
        for (let code = first; code <= last; code += 1) {
            const text = String.fromCodePoint(code);
            const index = font.charToGlyphIndex(text);
            if (index > 0) {
                characters.push({ text, index });
            }
        }
    }
    return characters;
}

// The indices of the lookups of the `liga` feature of the default language of the Latin script, in the order they
// apply (that of the lookup list).
function ligature_lookup_indices(gsub: OpentypeGsub): number[] {
    const latin = gsub.scripts.find((script) => script.tag === "latn");
    if (latin === undefined) {
        throw new Error("the font has no Latin script in its GSUB table");
    }
    const indices = latin.script.defaultLangSys.featureIndexes.flatMap((feature_index) => {
        const feature = gsub.features[feature_index];
        if (feature === undefined) {
            throw new Error(`the GSUB table has no feature ${String(feature_index)}`);
        }
        return feature.tag === "liga" ? feature.feature.lookupListIndexes : [];
    });
    return [...new Set(indices)].sort((left, right) => left - right);
}

// Every text made of one text of each list, in order.
function text_sequences(texts_per_position: readonly (readonly string[])[]): string[] {
    return texts_per_position.reduce<string[]>(
        (prefixes, texts) => prefixes.flatMap((prefix) => texts.map((text) => prefix + text)),
        [""],
    );
}

// The ligatures of each lookup, in the order they apply, whose components are all mapped characters. A component glyph
// which several characters share gives a ligature for each of them.
function lookups_ligatures(font: OpentypeFont, characters: readonly Glyph[]): Glyph[][] {
    const gsub = font.tables.gsub;
    if (gsub === undefined) {
        throw new Error("the font has no GSUB table");
    }
    const texts_per_glyph = new Map<number, string[]>();
    for (const character of characters) {
        texts_per_glyph.set(character.index, [...(texts_per_glyph.get(character.index) ?? []), character.text]);
    }
    return ligature_lookup_indices(gsub).map((lookup_index) => {
        const lookup = gsub.lookups[lookup_index];
        if (lookup?.lookupType !== LIGATURE_LOOKUP_TYPE) {
            throw new Error(`the liga lookup ${String(lookup_index)} isn't a ligature substitution`);
        }
        return lookup.subtables.flatMap((subtable) =>
            font.substitution.expandCoverage(subtable.coverage).flatMap((first_index, coverage_index) =>
                (subtable.ligatureSets[coverage_index] ?? []).flatMap((ligature) => {
                    const texts_per_position = [first_index, ...ligature.components].map(
                        (component_index) => texts_per_glyph.get(component_index) ?? [],
                    );
                    return text_sequences(texts_per_position).map((text) => ({ text, index: ligature.ligGlyph }));
                }),
            ),
        );
    });
}

// The advance of a glyph, in font units.
function glyph_advance(font: OpentypeFont, glyph: Glyph): number {
    const advance = font.glyphs.get(glyph.index).advanceWidth;
    if (advance === undefined) {
        throw new Error(`the glyph of ${JSON.stringify(glyph.text)} has no advance`);
    }
    return advance;
}

// The class of each row of a matrix, where equal rows share a class, numbered by first appearance. Also the index of
// the first row of each class.
function row_classes(matrix: readonly (readonly number[])[]): { classes: number[]; representatives: number[] } {
    const class_per_key = new Map<string, number>();
    const representatives: number[] = [];
    const classes = matrix.map((row, row_index) => {
        const key = row.join(",");
        let row_class = class_per_key.get(key);
        if (row_class === undefined) {
            row_class = representatives.length;
            class_per_key.set(key, row_class);
            representatives.push(row_index);
        }
        return row_class;
    });
    return { classes, representatives };
}

// A JavaScript string literal of a text, with every non-ASCII character escaped.
function ascii_literal(text: string): string {
    return JSON.stringify(text).replace(
        new RegExp(NON_ASCII, "g"),
        (character) => `\\u${character.charCodeAt(0).toString(16).padStart(4, "0")}`,
    );
}

// The texts of the ligatures of a lookup, by their first character, longest first (in the font's order otherwise).
function ligatures_by_first(ligatures: readonly Glyph[]): Map<string, string[]> {
    const texts_per_first = new Map<string, string[]>();
    for (const { text } of ligatures) {
        const first = text.slice(0, 1);
        texts_per_first.set(first, [...(texts_per_first.get(first) ?? []), text]);
    }
    for (const texts of texts_per_first.values()) {
        texts.sort((left, right) => right.length - left.length);
    }
    return texts_per_first;
}

// The source of the generated module.
function metrics_module(font: OpentypeFont, font_name: string): string {
    const characters = mapped_characters(font);
    const lookups = lookups_ligatures(font, characters);
    const glyphs = [...characters, ...lookups.flat()];
    if (new Set(glyphs.map((glyph) => glyph.text)).size !== glyphs.length) {
        throw new Error("two ligatures replace the same characters");
    }

    const kerning = glyphs.map((left) => glyphs.map((right) => font.getKerningValue(left.index, right.index)));
    const left = row_classes(kerning);
    const right = row_classes(glyphs.map((_, column) => kerning.map((row) => row[column] ?? 0)));
    const class_kerning = left.representatives.map((left_index) =>
        right.representatives.map((right_index) => kerning[left_index]?.[right_index] ?? 0),
    );
    const widest_advance = Math.max(...characters.map((character) => glyph_advance(font, character)));

    const glyph_lines = glyphs.map(
        (glyph, index) =>
            `${ascii_literal(glyph.text)}: [${String(glyph_advance(font, glyph))}, ` +
            `${String(left.classes[index])}, ${String(right.classes[index])}],`,
    );
    const lookup_lines = lookups.map((ligatures) => {
        const entries = [...ligatures_by_first(ligatures)].map(
            ([first, texts]) => `${ascii_literal(first)}: [${texts.map(ascii_literal).join(", ")}]`,
        );
        return `{ ${entries.join(", ")} },`;
    });
    const kerning_lines = class_kerning.map((row) => `[${row.join(", ")}],`);

    return [
        `// Generated by scripts/extract_font_metrics.ts from ${font_name}. Do not edit.`,
        "",
        "/** A glyph's advance in font units, and its kerning classes as the left and as the right glyph of a pair. */",
        "export type Glyph = readonly [advance: number, left_class: number, right_class: number];",
        "",
        "/** The font units per em. */",
        `export const UNITS_PER_EM = ${String(font.unitsPerEm)};`,
        "",
        "/** The widest advance of a character in {@link GLYPHS}, in font units. */",
        `export const WIDEST_ADVANCE = ${String(widest_advance)};`,
        "",
        "/** Each character and ligature, by its text (a ligature's is the characters it replaces). */",
        "export const GLYPHS: Readonly<Record<string, Glyph>> = {",
        ...glyph_lines,
        "};",
        "",
        "/**",
        " * The ligature lookups, in the order they apply. Each gives the texts of its ligatures by their first",
        " * character, longest first.",
        " */",
        "export const LIGATURE_LOOKUPS: readonly Readonly<Record<string, readonly string[]>>[] = [",
        ...lookup_lines,
        "];",
        "",
        "/** The kerning in font units, by the left glyph's class and the right glyph's class. */",
        "export const KERNING: readonly (readonly number[])[] = [",
        ...kerning_lines,
        "];",
        "",
    ].join("\n");
}

const [font_path, output_path, ...extra] = process.argv.slice(2);
if (font_path === undefined || output_path === undefined || extra.length > 0) {
    throw new Error("usage: node scripts/extract_font_metrics.ts <font.ttf> <output.ts>");
}

const bytes = readFileSync(font_path);
const font = opentype.parse(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
const source = await formatted(metrics_module(font, basename(font_path)), basename(output_path));
if (NON_ASCII.test(source)) {
    throw new Error(`the formatted module isn't ASCII: ${output_path}`);
}
writeFileSync(output_path, source);
