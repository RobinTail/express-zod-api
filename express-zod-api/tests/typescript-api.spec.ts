import {
  ensureTypeNode,
  f,
  isValidTypeName,
  literally,
  makeId,
  makeInterfaceProp,
  makeLiteralType,
  makePropertyIdentifier,
  makeUnion,
  printNode,
  replaceRefs,
  ts,
  type DeferredCode,
  type PrintNodeOptions,
  type Typeable,
} from "../src/typescript-api";

describe("TypeScript API", () => {
  describe("exports", () => {
    test("should expose factory and ast namespaces", () => {
      expect(typeof f.createIdentifier).toBe("function");
      expect(typeof ts.isIdentifier).toBe("function");
      expect(ts.SyntaxKind.StringKeyword).toBeTypeOf("number");
    });
  });

  describe("literally()", () => {
    test.each([
      ["hello", '"hello"'],
      [0, "0"],
      [42, "42"],
      [-1, "-1"],
      [1.5, "1.5"],
      [true, "true"],
      [false, "false"],
      [null, "null"],
      [123n, "123"],
    ])("should produce a literal for %s", (value, expected) => {
      expect(printNode(literally(value))).toBe(expected);
    });
  });

  describe("makeId()", () => {
    test("should create an identifier", () => {
      const node = makeId("User");
      expect(ts.isIdentifier(node)).toBe(true);
      expect(printNode(node)).toBe("User");
    });
  });

  describe("isValidTypeName()", () => {
    test.each([
      ["User", true],
      ["_User", true],
      ["$User", true],
      ["user2", true],
      ["A1_$", true],
      ["string", false],
      ["type", false],
      ["never", false],
      ["unknown", false],
      ["foo-bar", false],
      ["123abc", false],
      ["", false],
      ["has space", false],
    ])("should validate %s as %s", (name, expected) => {
      expect(isValidTypeName(name)).toBe(expected);
    });
  });

  describe("makePropertyIdentifier()", () => {
    test.each([
      ["name", "name"],
      ["_name", "_name"],
      ["$name", "$name"],
      ["content-type", '"content-type"'],
      ["0name", '"0name"'],
      [0, "0"],
      [42, "42"],
    ])("should create a property name for %s", (name, expected) => {
      expect(printNode(makePropertyIdentifier(name))).toBe(expected);
    });
  });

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

    test("should replace matching type references and keep others", () => {
      const node = f.createTypeLiteralNode([
        makeInterfaceProp("a", ensureTypeNode("A")),
        makeInterfaceProp("b", ensureTypeNode("B")),
      ]);
      const result = replaceRefs(node, (ref) =>
        ref === "A" ? "RenamedA" : undefined,
      );
      expect(printNode(result)).toContain("a: RenamedA;");
      expect(printNode(result)).toContain("b: B;");
    });

    test("should preserve the node when nothing changes", () => {
      const node = ensureTypeNode("Same");
      const result = replaceRefs(node, () => undefined);
      expect(result).toBe(node);
    });

    test("should replace nested references", () => {
      const node = ensureTypeNode("Array", [ensureTypeNode("Inner")]);
      const result = replaceRefs(node, (ref) =>
        ref === "Inner" ? "Outer" : undefined,
      );
      expect(printNode(result)).toBe("Array<Outer>");
    });
  });

  describe("ensureTypeNode()", () => {
    test.each<[ts.KeywordTypeSyntaxKind, string]>([
      [ts.SyntaxKind.StringKeyword, "string"],
      [ts.SyntaxKind.NumberKeyword, "number"],
      [ts.SyntaxKind.BooleanKeyword, "boolean"],
      [ts.SyntaxKind.AnyKeyword, "any"],
      [ts.SyntaxKind.UnknownKeyword, "unknown"],
      [ts.SyntaxKind.NeverKeyword, "never"],
    ])("should create a keyword type for syntax kind %#", (kind, expected) => {
      expect(printNode(ensureTypeNode(kind))).toBe(expected);
    });

    test("should create a type reference from a string", () => {
      expect(printNode(ensureTypeNode("MyType"))).toBe("MyType");
    });

    test("should create a type reference from an identifier", () => {
      expect(printNode(ensureTypeNode(makeId("MyType")))).toBe("MyType");
    });

    test("should pass through an existing type node", () => {
      const node = f.createKeywordTypeNode(ts.SyntaxKind.VoidKeyword);
      expect(ensureTypeNode(node)).toBe(node);
    });

    test("should create a type reference with arguments", () => {
      const node = ensureTypeNode("Record", [
        ts.SyntaxKind.StringKeyword,
        ts.SyntaxKind.NumberKeyword,
      ]);
      expect(printNode(node)).toBe("Record<string, number>");
    });

    test("should accept identifier and node args", () => {
      const node = ensureTypeNode(makeId("Map"), [
        makeId("K"),
        ensureTypeNode("V"),
      ]);
      expect(printNode(node)).toBe("Map<K, V>");
    });
  });

  describe("makeUnion()", () => {
    test("should create a union and dedupe primitive keywords", () => {
      const node = makeUnion([
        ensureTypeNode(ts.SyntaxKind.StringKeyword),
        ensureTypeNode(ts.SyntaxKind.StringKeyword),
        ensureTypeNode(ts.SyntaxKind.NumberKeyword),
      ]);
      expect(printNode(node)).toBe("string | number");
    });

    test("should keep distinct non-primitive members", () => {
      const node = makeUnion([ensureTypeNode("A"), ensureTypeNode("B")]);
      expect(printNode(node)).toBe("A | B");
    });

    test("should dedupe the same non-primitive node instance", () => {
      const ref = ensureTypeNode("A");
      const node = makeUnion([ref, ref, ensureTypeNode("B")]);
      expect(printNode(node)).toBe("A | B");
    });

    test("should handle a single member", () => {
      const node = makeUnion([ensureTypeNode(ts.SyntaxKind.BooleanKeyword)]);
      expect(printNode(node)).toBe("boolean");
    });
  });

  describe("printNode()", () => {
    test("should print a node", () => {
      expect(printNode(ensureTypeNode("X"))).toBe("X");
    });

    test("should accept printer options", () => {
      const node = f.createTypeLiteralNode([
        makeInterfaceProp("a", ts.SyntaxKind.StringKeyword),
      ]);
      expect(printNode(node, { preserveSourceNewlines: false })).toBe(
        "{\n    a: string;\n}",
      );
    });
  });

  describe("makeInterfaceProp()", () => {
    test("should create a required property", () => {
      const node = makeInterfaceProp("name", ts.SyntaxKind.StringKeyword);
      expect(printNode(node)).toBe("name: string;");
    });

    test("should create an optional property with undefined by default", () => {
      const node = makeInterfaceProp("name", ts.SyntaxKind.StringKeyword, {
        isOptional: true,
      });
      expect(printNode(node)).toBe("name?: string | undefined;");
    });

    test("should create an optional property without undefined when disabled", () => {
      const node = makeInterfaceProp("name", ts.SyntaxKind.StringKeyword, {
        isOptional: true,
        hasUndefined: false,
      });
      expect(printNode(node)).toBe("name?: string;");
    });

    test("should add undefined without making it optional", () => {
      const node = makeInterfaceProp("name", ts.SyntaxKind.StringKeyword, {
        hasUndefined: true,
      });
      expect(printNode(node)).toBe("name: string | undefined;");
    });

    test("should support quoted property names", () => {
      const node = makeInterfaceProp(
        "content-type",
        ts.SyntaxKind.StringKeyword,
      );
      expect(printNode(node)).toBe('"content-type": string;');
    });

    test("should add jsdoc for comment and deprecation", () => {
      const node = makeInterfaceProp("name", ts.SyntaxKind.StringKeyword, {
        comment: "some description",
        isDeprecated: true,
      });
      expect(printNode(node)).toBe(
        ["/** @deprecated some description */", "name: string;"].join("\n"),
      );
    });

    test("should sanitize comment terminators", () => {
      const node = makeInterfaceProp("name", ts.SyntaxKind.StringKeyword, {
        comment: "before */ after",
      });
      expect(printNode(node)).toBe(
        ["/** before *\\/ after */", "name: string;"].join("\n"),
      );
    });
  });

  describe("makeLiteralType()", () => {
    test.each([
      ["hello", '"hello"'],
      [1, "1"],
      [true, "true"],
      [false, "false"],
      [null, "null"],
      [123n, "123"],
    ])("should create a literal type for %s", (value, expected) => {
      expect(printNode(makeLiteralType(value))).toBe(expected);
    });
  });

  describe("types", () => {
    test("should expose public type shapes", () => {
      expectTypeOf<Typeable>().toEqualTypeOf<
        ts.TypeNode | ts.Identifier | string | ts.KeywordTypeSyntaxKind
      >();
      expectTypeOf<DeferredCode>().toEqualTypeOf<
        (opts?: PrintNodeOptions) => string
      >();
      expectTypeOf<PrintNodeOptions>().toExtend<{
        preserveSourceNewlines?: boolean | undefined;
      }>();
    });
  });
});
