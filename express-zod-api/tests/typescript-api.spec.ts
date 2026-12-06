import {
  ensureTypeNode,
  f,
  makeInterfaceProp,
  printNode,
  replaceRefs,
} from "../src/typescript-api";

describe("TypeScript API", () => {
  describe("replaceRefs()", () => {
    test("should keep synthetic comments when recreating nodes", () => {
      const node = f.createTypeLiteralNode([
        makeInterfaceProp("subject", ensureTypeNode("SomeRef"), {
          comment: "some description",
        }),
      ]);
      const result = replaceRefs(node, (ref) =>
        ref === "SomeRef" ? "Replaced" : undefined,
      );
      expect(printNode(result)).toBe(
        [
          "{",
          "    /** some description */",
          "    subject: Replaced;",
          "}",
        ].join("\n"),
      );
    });
  });
});
