import type { SkillCatalogLayoutRule, SkillCatalogNamespace } from "@pim/shared";

const NAMESPACE_RE = /^project:[A-Za-z0-9](?:[A-Za-z0-9._-]{0,127})$/;

export class SkillCatalogLayoutError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SkillCatalogLayoutError";
  }
}

type GlobToken =
  | { kind: "literal"; value: string }
  | { kind: "character" | "segment" | "recursive" | "directories" };

interface CompiledGlob {
  glob: string;
  tokens: GlobToken[];
  wildcardCount: number;
}

export interface CompiledLayoutRule extends CompiledGlob {
  namespace: string;
}

export interface CompiledSkillLayout {
  rules: CompiledLayoutRule[];
  excludes: CompiledGlob[];
}

export function isSkillCatalogNamespace(value: string): value is SkillCatalogNamespace {
  return value === "shared" || NAMESPACE_RE.test(value);
}

export function normalizeCatalogPath(value: string): string {
  const path = value.trim();
  if (
    !path ||
    path.startsWith("/") ||
    path.endsWith("/") ||
    path.includes("\\") ||
    path.includes("\0") ||
    path.split("/").some((part) => !part || part === "." || part === "..")
  ) {
    throw new SkillCatalogLayoutError(`Invalid repository path: ${value}`);
  }
  return path;
}

function compileGlob(globValue: string): CompiledGlob {
  const glob = normalizeCatalogPath(globValue);
  const tokens: GlobToken[] = [];
  let wildcardCount = 0;

  for (let index = 0; index < glob.length; index += 1) {
    const char = glob[index];
    if (char === "*") {
      wildcardCount += 1;
      if (glob[index + 1] === "*") {
        index += 1;
        if (glob[index + 1] === "/") {
          tokens.push({ kind: "directories" });
          index += 1;
        } else {
          tokens.push({ kind: "recursive" });
        }
      } else {
        tokens.push({ kind: "segment" });
      }
      continue;
    }
    if (char === "?") {
      tokens.push({ kind: "character" });
      continue;
    }
    tokens.push({ kind: "literal", value: char });
  }

  return { glob, tokens, wildcardCount };
}

function isRecursiveCharacter(char: string): boolean {
  return char !== "\n" && char !== "\r" && char !== "\u2028" && char !== "\u2029";
}

function matchGlob(path: string, glob: CompiledGlob): string[] | null {
  const { tokens } = glob;
  // Suffix reachability bounds matching to O(tokens * path), without backtracking.
  const matches = Array.from(
    { length: tokens.length + 1 },
    () => new Uint8Array(path.length + 1),
  );
  matches[tokens.length][path.length] = 1;

  for (let index = tokens.length - 1; index >= 0; index -= 1) {
    const token = tokens[index];
    const current = matches[index];
    const next = matches[index + 1];
    let directoryMatch = false;
    for (let offset = path.length; offset >= 0; offset -= 1) {
      const char = path[offset];
      const hasCharacter = offset < path.length;
      switch (token.kind) {
        case "literal":
          current[offset] = Number(hasCharacter && char === token.value && next[offset + 1] === 1);
          break;
        case "character":
          current[offset] = Number(hasCharacter && char !== "/" && next[offset + 1] === 1);
          break;
        case "segment":
        case "recursive": {
          const canConsume = hasCharacter && (
            token.kind === "segment" ? char !== "/" : isRecursiveCharacter(char)
          );
          current[offset] = Number(next[offset] === 1 || (canConsume && current[offset + 1] === 1));
          break;
        }
        case "directories":
          directoryMatch = hasCharacter && (
            (char === "/" && next[offset + 1] === 1) ||
            (isRecursiveCharacter(char) && directoryMatch)
          );
          current[offset] = Number(next[offset] === 1 || directoryMatch);
          break;
      }
    }
  }
  if (matches[0][0] === 0) return null;

  const captures: string[] = [];
  let offset = 0;
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];
    if (token.kind === "literal" || token.kind === "character") {
      offset += 1;
      continue;
    }

    // Choose the longest feasible capture, preserving the previous greedy semantics.
    const next = matches[index + 1];
    let end = offset;
    while (
      end < path.length &&
      (token.kind === "segment" ? path[end] !== "/" : isRecursiveCharacter(path[end]))
    ) {
      end += 1;
    }
    if (token.kind === "directories") {
      while (end > offset && (path[end - 1] !== "/" || next[end] === 0)) {
        end -= 1;
      }
      captures.push(end > offset ? path.slice(offset, end - 1) : "");
    } else {
      while (next[end] === 0) end -= 1;
      captures.push(path.slice(offset, end));
    }
    offset = end;
  }
  return captures;
}

function validateNamespaceTemplate(template: string, wildcardCount: number): void {
  if (!template || template.length > 160) {
    throw new SkillCatalogLayoutError("Layout-rule namespace must be 1-160 characters");
  }
  const placeholders = [...template.matchAll(/\{(\d+)\}/g)];
  for (const match of placeholders) {
    const capture = Number(match[1]);
    if (!Number.isInteger(capture) || capture < 1 || capture > wildcardCount) {
      throw new SkillCatalogLayoutError(
        `Namespace placeholder {${match[1]}} has no matching wildcard`,
      );
    }
  }
  const sample = template.replace(/\{\d+\}/g, "sample");
  if (!isSkillCatalogNamespace(sample)) {
    throw new SkillCatalogLayoutError(
      `Namespace template must resolve to "shared" or "project:<id>": ${template}`,
    );
  }
}

export function compileSkillLayout(
  layoutRules: SkillCatalogLayoutRule[],
  excludeGlobs: string[] = [],
): CompiledSkillLayout {
  if (layoutRules.length === 0) {
    throw new SkillCatalogLayoutError("At least one layout rule is required");
  }

  const rules = layoutRules.map((rule) => {
    const compiled = compileGlob(rule.glob);
    validateNamespaceTemplate(rule.namespace, compiled.wildcardCount);
    return { ...compiled, namespace: rule.namespace };
  });
  const excludes = excludeGlobs.map(compileGlob);
  return { rules, excludes };
}

function renderNamespace(template: string, captures: string[]): SkillCatalogNamespace | null {
  const namespace = template.replace(/\{(\d+)\}/g, (_match, index: string) => {
    return captures[Number(index) - 1] ?? "";
  });
  return isSkillCatalogNamespace(namespace) ? namespace : null;
}

export function deriveSkillNamespace(
  pathValue: string,
  layout: CompiledSkillLayout,
): SkillCatalogNamespace | null {
  const path = normalizeCatalogPath(pathValue);
  if (layout.excludes.some((exclude) => matchGlob(path, exclude) !== null)) return null;

  for (const rule of layout.rules) {
    const captures = matchGlob(path, rule);
    if (captures === null) continue;
    return renderNamespace(rule.namespace, captures);
  }
  return null;
}

