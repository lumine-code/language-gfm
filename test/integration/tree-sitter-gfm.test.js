const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
describe("GitHub Flavored Markdown tree-sitter grammar", () => {
  let editor;

  const scopesFor = (row, column) =>
    editor.analyzeSyntax(require.resolve("../../spec/helpers/syntax-inspection"), "scopes", {
      position: [row, column],
    });

  const root = (types = []) =>
    editor.analyzeSyntax(require.resolve("../../spec/helpers/syntax-inspection"), "root", {
      types,
    });
  const layersFor = (scopeName) =>
    editor.analyzeSyntax(require.resolve("../../spec/helpers/syntax-inspection"), "layers", {
      scopeName,
    });

  const setText = async (text) => {
    editor.setText(text);
    await editor.whenGrammarSettled();
  };

  beforeEach(async () => {
    await lumine.packages.activatePackage("language-gfm");
    editor = await lumine.workspace.open();
    editor.setGrammar(lumine.grammars.grammarForScopeName("source.gfm"));
  });

  afterEach(() => editor?.destroy());

  it("keeps intraword underscores literal across scientific notation", async () => {
    const text = "Teraz jest poprawne Φ_2. Współczynnik λ_4 przyjęty na korzyść bezpieczną.";
    await setText(`${text}\n`);
    for (const token of ["_2", "Współczynnik", "λ_4"]) {
      assert.ok(!(await scopesFor(0, text.indexOf(token))).includes("markup.italic.gfm"));
      assert.ok(!(await scopesFor(0, text.indexOf(token))).includes("markup.bold.gfm"));
    }
  });

  for (const [text, scope] of [
    ["_tekst1_", "markup.italic.gfm"],
    ["__tekst1__", "markup.bold.gfm"],
  ]) {
    it(`highlights numeric suffixes inside ${text}`, async () => {
      await setText(`${text}\n`);
      assert.ok((await scopesFor(0, text.indexOf("1"))).includes(scope));
      assert.ok((await scopesFor(0, 0)).includes("punctuation.definition.emphasis.begin.gfm"));
      assert.ok(
        (await scopesFor(0, text.length - 1)).includes("punctuation.definition.emphasis.end.gfm"),
      );
    });
  }

  it("updates underscore emphasis correctly through edits and undo", async () => {
    await setText("Φ_2. Współczynnik λ_4\n");
    editor.getBuffer().setTextInRange(
      [
        [0, 0],
        [0, 3],
      ],
      "_2_",
    );
    await editor.whenGrammarSettled();
    assert.ok((await scopesFor(0, 1)).includes("markup.italic.gfm"));
    assert.ok(!(await scopesFor(0, 7)).includes("markup.italic.gfm"));
    editor.undo();
    await editor.whenGrammarSettled();
    assert.ok(!(await scopesFor(0, 1)).includes("markup.italic.gfm"));
    assert.ok(!(await scopesFor(0, 7)).includes("markup.italic.gfm"));
  });

  it("leaves angle delimiters outside the highlighted link destination", async () => {
    const text = "[label](<target.md>)";
    await setText(`${text}\n`);
    assert.ok((await scopesFor(0, text.indexOf("target"))).includes("markup.underline.link.gfm"));
    assert.ok((await scopesFor(0, text.indexOf(".md") + 2)).includes("markup.underline.link.gfm"));
    assert.ok(!(await scopesFor(0, text.indexOf("<"))).includes("markup.underline.link.gfm"));
    assert.ok(!(await scopesFor(0, text.indexOf(">"))).includes("markup.underline.link.gfm"));
  });

  it("keeps empty cells inside one table after deleting cell content", async () => {
    await setText("| a | b |\n|---|---|\n| x | y |\n| z | w |\n");
    editor.getBuffer().setTextInRange(
      [
        [2, 1],
        [2, 4],
      ],
      "",
    );
    await editor.whenGrammarSettled();
    const syntax = await root(["pipe_table", "pipe_table_row"]);
    assert.equal(syntax.hasError, false);
    assert.equal(syntax.nodes.pipe_table.length, 1);
    assert.equal(syntax.nodes.pipe_table_row.length, 2);
    assert.ok((await scopesFor(2, 3)).includes("markup.other.table-cell.data.gfm"));
  });

  it("keeps a non-one ordered marker inside its paragraph", async () => {
    await setText("Paragraph\n2. continuation\n");
    const syntax = await root(["list", "paragraph"]);
    assert.equal(syntax.hasError, false);
    assert.deepEqual(syntax.nodes.list, []);
    assert.equal(syntax.nodes.paragraph.length, 1);
  });

  it("parses the last heading without a final newline", async () => {
    await setText("# Heading");
    assert.equal((await root()).hasError, false);
    assert.ok((await scopesFor(0, 3)).includes("markup.heading.heading-1.gfm"));
  });

  it("keeps display math opaque and injects the LaTeX grammar", async () => {
    await lumine.packages.activatePackage("language-latex");
    await setText("$$\na\n=\nb\n$$\n\n# Heading\n");
    const syntax = await root(["latex_block", "setext_heading"]);
    assert.equal(syntax.hasError, false);
    assert.equal(syntax.nodes.latex_block.length, 1);
    assert.deepEqual(syntax.nodes.setext_heading, []);
    assert.ok((await scopesFor(2, 0)).includes("markup.raw.block.math.gfm"));
    assert.ok((await scopesFor(2, 0)).includes("text.tex.latex"));
    assert.ok((await scopesFor(6, 3)).includes("markup.heading.heading-1.gfm"));
  });

  it("keeps quotation prefixes outside the injected display math", async () => {
    await lumine.packages.activatePackage("language-latex");
    await setText("> $$\n> a = b\n> $$\n");
    assert.ok((await scopesFor(1, 4)).includes("text.tex.latex"));
    assert.ok(!(await scopesFor(1, 0)).includes("text.tex.latex"));
    assert.ok((await scopesFor(1, 0)).includes("markup.quote.blockquote.gfm"));
  });

  for (const comment of ["<!-->", "<!--->"]) {
    it(`ends the short ${comment} comment before the following heading`, async () => {
      await setText(`${comment}\n\n# Visible heading\n`);
      const syntax = await root(["atx_heading"]);
      assert.equal(syntax.hasError, false);
      assert.deepEqual(syntax.nodes.atx_heading, ["# Visible heading\n"]);
      assert.ok((await scopesFor(2, 3)).includes("markup.heading.heading-1.gfm"));
    });
  }

  it("bounds deep scanner state and preserves following headings after an edit", async () => {
    await setText(`${"> ".repeat(1800)}deep\n\n# Visible heading\n`);
    assert.equal((await root()).hasError, false);
    editor.getBuffer().setTextInRange(
      [
        [2, 2],
        [2, 9],
      ],
      "Updated",
    );
    await editor.whenGrammarSettled();
    const syntax = await root(["atx_heading"]);
    assert.equal(syntax.hasError, false);
    assert.deepEqual(syntax.nodes.atx_heading, ["# Updated heading\n"]);
  });

  it("keeps non-ASCII code points out of ordered-list markers", async () => {
    await setText("1\u0661. prose\n\n# Visible heading\n");
    const syntax = await root(["list_item", "atx_heading"]);
    assert.equal(syntax.hasError, false);
    assert.deepEqual(syntax.nodes.list_item, []);
    assert.equal(syntax.nodes.atx_heading.length, 1);
  });

  describe("inline content inside table cells", () => {
    const TABLE = [
      "| `verb` | means |",
      "| ------ | ----- |",
      "| `toggle-focus` | focus *this* surface |",
      "",
    ].join("\n");

    beforeEach(async () => {
      await setText(TABLE);
    });

    it("parses the table without error", async () => {
      assert.equal((await root()).hasError, false);
    });

    it("highlights a code span in a header cell", async () => {
      assert.ok((await scopesFor(0, 4)).includes("markup.raw.inline.gfm"));
      assert.ok(
        (await scopesFor(0, 2)).includes("punctuation.definition.begin.string.inline-code.gfm"),
      );
    });

    it("highlights a code span in a data cell", async () => {
      assert.ok((await scopesFor(2, 5)).includes("markup.raw.inline.gfm"));
    });

    it("highlights emphasis in a data cell", async () => {
      assert.ok((await scopesFor(2, 26)).includes("markup.italic.gfm"));
    });

    it("keeps the cell scope underneath the inline scopes", async () => {
      assert.ok((await scopesFor(2, 5)).includes("markup.other.table-cell.data.gfm"));
      assert.ok((await scopesFor(0, 4)).includes("markup.other.table-cell.header.gfm"));
    });

    it("leaves the cell separators outside the inline layer", async () => {
      assert.ok(!(await scopesFor(2, 0)).includes("markup.raw.inline.gfm"));
      assert.ok(!(await scopesFor(2, 17)).includes("markup.raw.inline.gfm"));
    });

    it("keeps one inline language layer per cell", async () => {
      const layers = await layersFor("source.gfm.inline");
      assert.equal(layers.length, 4);
    });
  });

  describe("inline content outside tables", () => {
    beforeEach(async () => {
      await setText("A paragraph with `code` and *emphasis*.\n");
    });

    it("still highlights a code span in a paragraph", async () => {
      assert.ok((await scopesFor(0, 18)).includes("markup.raw.inline.gfm"));
    });

    it("still highlights emphasis in a paragraph", async () => {
      assert.ok((await scopesFor(0, 29)).includes("markup.italic.gfm"));
    });

    it("highlights command names with punctuation in a code span", async () => {
      await setText("A paragraph with `title-bar:toggle`.\n");
      assert.ok((await scopesFor(0, 20)).includes("markup.raw.inline.gfm"));
    });
  });

  it("resolves fenced languages and replaces the child parser after an edit", async () => {
    await lumine.packages.activatePackage("language-javascript");
    await lumine.packages.activatePackage("language-css");
    await setText("```JS\nconst value = 1;\n```\n");
    assert.ok((await scopesFor(1, 2)).includes("source.js"));
    const buffer = editor.getBuffer();
    buffer.setTextInRange(
      [
        [0, 3],
        [0, 5],
      ],
      "CSS",
    );
    buffer.setTextInRange(
      [
        [1, 0],
        [1, Infinity],
      ],
      ".card { color: red; }",
    );
    await editor.whenGrammarSettled();
    assert.ok((await scopesFor(1, 2)).includes("source.css"));
    assert.ok(!(await scopesFor(1, 2)).includes("source.js"));
    assert.deepEqual(await layersFor("source.js"), []);
  });

  it("aggregates inline HTML tags within each paragraph and skips plain prose", async () => {
    await lumine.packages.activatePackage("language-html");
    await setText("A <b>bold</b> and <i>italic</i>.\n\nAnother <em>tag</em>.\n\nPlain prose.\n");
    const layers = await layersFor("text.html.basic");
    assert.equal(layers.length, 2);
    assert.deepEqual(layers.map((layer) => layer.rangeCount).sort(), [2, 4]);
    assert.ok((await scopesFor(0, 3)).includes("entity.name.tag.inline.b.html"));
    assert.ok((await scopesFor(0, 19)).includes("entity.name.tag.inline.i.html"));
  });
});
