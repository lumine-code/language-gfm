const { describe, beforeEach, it } = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");

// The fixture beside this file is a plain sample of the language — the file to
// open when you want to look at the highlighting rather than assert on it. This
// spec is only what stops the sample quietly rotting: the grammar still claims
// it, and it still tokenizes.

describe("GitHub Flavored Markdown sample fixtures", () => {
  beforeEach(async () => {
    await lumine.packages.activatePackage("language-python");
    await lumine.packages.activatePackage("language-javascript");
    await lumine.packages.activatePackage("language-gfm");
  });

  it("parses sample.md without error", async () => {
    const editor = await lumine.workspace.open(
      path.join(__dirname, "../../spec/fixtures", "sample.md"),
    );
    try {
      await editor.whenGrammarSettled();
      const root = await editor.analyzeSyntax(
        require.resolve("../../spec/helpers/syntax-inspection"),
        "root",
      );
      assert.equal(editor.getGrammar().scopeName, "source.gfm");
      assert.equal(root.hasError, false);
    } finally {
      editor.destroy();
    }
  });
});
