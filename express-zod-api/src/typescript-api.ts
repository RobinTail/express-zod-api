import * as R from "ramda";
import * as f from "typescript/ast/factory"; // oxlint-disable-line allowed/dependencies -- opt-in export
import * as ts from "typescript/ast"; // oxlint-disable-line allowed/dependencies -- opt-in export
import {
  API,
  type EmitContext,
  type PrintNodeOptions,
  type Printer,
} from "typescript/sync"; // oxlint-disable-line allowed/dependencies -- opt-in export

export { f, ts, type PrintNodeOptions };

const safePropRegex = /^[A-Za-z_$][A-Za-z0-9_$]*$/;

const primitives = new Set<ts.SyntaxKind>([
  ts.SyntaxKind.AnyKeyword,
  ts.SyntaxKind.BigIntKeyword,
  ts.SyntaxKind.BooleanKeyword,
  ts.SyntaxKind.NeverKeyword,
  ts.SyntaxKind.NumberKeyword,
  ts.SyntaxKind.ObjectKeyword,
  ts.SyntaxKind.StringKeyword,
  ts.SyntaxKind.SymbolKeyword,
  ts.SyntaxKind.UndefinedKeyword,
  ts.SyntaxKind.UnknownKeyword,
  ts.SyntaxKind.VoidKeyword,
] satisfies ts.KeywordTypeSyntaxKind[]);

export type Typeable =
  | ts.TypeNode
  | ts.Identifier
  | string
  | ts.KeywordTypeSyntaxKind;
export type DeferredCode = (opts?: PrintNodeOptions) => string;

// oxfmt-ignore
export const literally = <T extends string | null | boolean | number | bigint>(
  subj: T,
) => (
  typeof subj === "number" ? f.createNumericLiteral(subj.toString(), ts.TokenFlags.None)
  : typeof subj === "bigint" ? f.createBigIntLiteral(subj.toString(), ts.TokenFlags.None)
  : typeof subj === "boolean" ? subj
    ? f.createKeywordExpression(ts.SyntaxKind.TrueKeyword)
    : f.createKeywordExpression(ts.SyntaxKind.FalseKeyword)
  : subj === null ? f.createKeywordExpression(ts.SyntaxKind.NullKeyword)
  : f.createStringLiteral(subj, ts.TokenFlags.None)
) as T extends string ? ts.StringLiteral : T extends number ? ts.NumericLiteral
  : T extends boolean ? ts.BooleanLiteral : T extends bigint ? ts.BigIntLiteral : ts.NullLiteral;

export const makeId = (name: string) => f.createIdentifier(name);

/** @desc Checks the name to be a valid identifier that is not a keyword (such as "string" or "type") */
export const isValidTypeName = (name: string) =>
  safePropRegex.test(name) && ts.stringToToken(name) === undefined;

export const makePropertyIdentifier = (name: string | number) =>
  typeof name === "string" && safePropRegex.test(name)
    ? makeId(name)
    : literally(name);

/** @desc Replaces the type references by name, returning undefined from the replacer keeps the reference */
export const replaceRefs = (
  node: ts.TypeNode,
  replacer: (name: string) => string | undefined,
) => {
  const visit = (subject: ts.Node): ts.Node => {
    const name =
      ts.isTypeReferenceNode(subject) && ts.isIdentifier(subject.typeName)
        ? replacer(subject.typeName.text)
        : undefined;
    if (name) return copyJsDoc(ensureTypeNode(name), subject);
    const updated = ts.visitEachChild(subject, visit);
    return updated === subject ? updated : copyJsDoc(updated, subject);
  };
  return ts.visitNode(node, visit) as ts.TypeNode;
};

export const ensureTypeNode = (
  subject: Typeable,
  args?: Typeable[], // only for string and id
): ts.TypeNode =>
  typeof subject === "number"
    ? f.createKeywordTypeNode(subject)
    : typeof subject === "string" || ts.isIdentifier(subject)
      ? f.createTypeReferenceNode(
          typeof subject === "string" ? makeId(subject) : subject,
          args && R.map(ensureTypeNode, args),
        )
      : subject;

/**
 * @internal
 * ensures distinct union (unique primitives)
 * */
export const makeUnion = (entries: ts.TypeNode[]) => {
  const nodes = new Map<ts.TypeNode | ts.KeywordTypeSyntaxKind, ts.TypeNode>();
  for (const entry of entries)
    nodes.set(isPrimitive(entry) ? entry.kind : entry, entry);
  return f.createUnionTypeNode(Array.from(nodes.values()));
};

const isPrimitive = (node: ts.TypeNode): node is ts.KeywordTypeNode =>
  primitives.has(node.kind);

let printing: { printer: Printer; emitContext: EmitContext } | undefined;

const getPrinting = () => {
  if (!printing) {
    const printer = new API().printer;
    printing = { printer, emitContext: printer.createEmitContext() };
  }
  return printing;
};

/** @desc Copies the synthetic leading comments stored in the emit context to a cloned node */
const copyJsDoc = <T extends ts.Node>(target: T, src: ts.Node) => {
  const { emitContext } = getPrinting();
  const comments = emitContext.getSyntheticLeadingComments(src);
  if (comments) emitContext.setSyntheticLeadingComments(target, [...comments]);
  return target;
};

const addJsDoc = <T extends ts.Node>(node: T, text: string) => {
  getPrinting().emitContext.addSyntheticLeadingComment(
    node,
    ts.SyntaxKind.MultiLineCommentTrivia,
    `* ${text.replaceAll("*/", "*\\/")} `,
    true,
    false,
  );
  return node;
};

export const printNode = (node: ts.Node, opts?: PrintNodeOptions) => {
  const { printer, emitContext } = getPrinting();
  return printer.printNode(node, { ...opts, emitContext });
};

export const makeInterfaceProp = (
  name: string | number,
  value: Typeable,
  {
    isOptional,
    hasUndefined = isOptional,
    isDeprecated,
    comment,
  }: {
    isOptional?: boolean;
    hasUndefined?: boolean;
    isDeprecated?: boolean;
    comment?: string;
  } = {},
) => {
  const propType = ensureTypeNode(value);
  const node = f.createPropertySignatureDeclaration(
    undefined,
    makePropertyIdentifier(name),
    isOptional ? f.createToken(ts.SyntaxKind.QuestionToken) : undefined,
    hasUndefined
      ? makeUnion([propType, ensureTypeNode(ts.SyntaxKind.UndefinedKeyword)])
      : propType,
  );
  const jsdoc = R.reject(R.isNil, [
    isDeprecated ? "@deprecated" : undefined,
    comment,
  ]);
  return jsdoc.length ? addJsDoc(node, jsdoc.join(" ")) : node;
};

export const makeLiteralType = (subj: Parameters<typeof literally>[0]) =>
  f.createLiteralTypeNode(literally(subj));
