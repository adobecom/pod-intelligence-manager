import { spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import {
  compileSkillLayout,
  deriveSkillNamespace,
  SkillCatalogLayoutError,
} from "../skill-catalog-layout.js";
import { parseSkillMarkdown } from "../skill-catalog-markdown.js";

describe("skill catalog layout rules", () => {
  const layout = compileSkillLayout(
    [
      {
        glob: "projects/*/skills/**/*.md",
        namespace: "project:{1}",
      },
      {
        glob: "shared/skills/**/*.md",
        namespace: "shared",
      },
    ],
    ["projects/*/skills/**/context-*.md"],
  );

  it("derives captured project and shared namespaces", () => {
    expect(
      deriveSkillNamespace("projects/greenfield/skills/review.md", layout),
    ).toBe("project:greenfield");
    expect(
      deriveSkillNamespace(
        "projects/existing/skills/security/review.md",
        layout,
      ),
    ).toBe("project:existing");
    expect(deriveSkillNamespace("shared/skills/review.md", layout)).toBe(
      "shared",
    );
  });

  it("applies excludes before ordered layout rules", () => {
    expect(
      deriveSkillNamespace(
        "projects/example/skills/internal/context-review.md",
        layout,
      ),
    ).toBeNull();
    expect(deriveSkillNamespace("projects/example/README.md", layout)).toBeNull();
  });

  it("accepts the first skill in a namespace that is not cataloged yet", () => {
    expect(
      deriveSkillNamespace("projects/brand-new/skills/first.md", layout),
    ).toBe("project:brand-new");
  });

  it("rejects namespace placeholders without a wildcard capture", () => {
    expect(() =>
      compileSkillLayout([
        { glob: "shared/skills/*.md", namespace: "project:{2}" },
      ]),
    ).toThrow(SkillCatalogLayoutError);
  });

  it.each([
    ["projects/*-*/skills/*.md", "projects/alpha-beta-gamma/skills/review.md", "project:{1}.{2}", "project:alpha-beta.gamma"],
    ["skills/**/review.md", "skills/review.md", "project:x{1}", "project:x"],
    ["skills/**/review.md", "skills/team/review.md", "project:x{1}", "project:xteam"],
    ["**/*/*.md", "a/b/c/d.md", "project:{2}.{3}", "project:c.d"],
    ["skills/*?*.md", "skills/abc.md", "project:{1}.{2}", "project:ab."],
    ["skills/*?*.md", "skills/a.md", "project:x{1}{2}", "project:x"],
    ["skills/*.md", "skills/nested/review.md", "shared", null],
    ["skills/?.md", "skills/ab.md", "shared", null],
    ["skills/?.md", "skills/a.md", "shared", "shared"],
    ["skills/review[1]+(draft).md", "skills/review[1]+(draft).md", "shared", "shared"],
    ["skills/review[1].md", "skills/review1.md", "shared", null],
    ["skills/*.md", "skills/a\nb.md", "shared", "shared"],
    ["skills/**.md", "skills/a\nb.md", "shared", null],
    ["skills/**/review.md", "skills/a\nb/review.md", "shared", null],
  ])("matches %s against %s with existing capture semantics", (glob, path, namespace, expected) => {
    const compiled = compileSkillLayout([{ glob, namespace }]);
    expect(deriveSkillNamespace(path, compiled)).toBe(expected);
  });

  it("does not fall through when the first matching rule renders an invalid namespace", () => {
    const compiled = compileSkillLayout([
      { glob: "**/review.md", namespace: "project:{1}" },
      { glob: "**", namespace: "shared" },
    ]);
    expect(deriveSkillNamespace("a/b/review.md", compiled)).toBeNull();
  });

  it("bounds ambiguous wildcard matching for both rules and exclusions", () => {
    const moduleUrl = new URL("../skill-catalog-layout.ts", import.meta.url).href;
    const result = spawnSync(process.execPath, [
      "--import", "tsx",
      "--input-type=module",
      "--eval", `
        import { compileSkillLayout, deriveSkillNamespace } from ${JSON.stringify(moduleUrl)};
        const cases = [
          ["*a".repeat(24) + "b", "a".repeat(96), "a".repeat(96) + "b"],
          ["**a".repeat(24) + "b", "a".repeat(96), "a".repeat(96) + "b"],
          ["**/".repeat(24) + "missing.md", "a/".repeat(96) + "review.md", "a/".repeat(96) + "missing.md"],
        ];
        const results = cases.map(([glob, miss, hit]) => {
          const rule = compileSkillLayout([{ glob, namespace: "shared" }]);
          const exclude = compileSkillLayout([{ glob: "**", namespace: "shared" }], [glob]);
          return [
            deriveSkillNamespace(miss, rule),
            deriveSkillNamespace(hit, rule),
            deriveSkillNamespace(miss, exclude),
            deriveSkillNamespace(hit, exclude),
          ];
        });
        console.log(JSON.stringify(results));
      `,
    ], { encoding: "utf8", timeout: 10_000 });

    expect(result.error).toBeUndefined();
    expect(result.status, result.stderr).toBe(0);
    expect(JSON.parse(result.stdout)).toEqual(
      Array.from({ length: 3 }, () => [null, "shared", "shared", null]),
    );
  }, 15_000);
});

describe("skill Markdown metadata extraction", () => {
  it("reads quoted and folded frontmatter fields", () => {
    const parsed = parseSkillMarkdown(
      "projects/example/skills/SKILL.md",
      [
        "---",
        "name: 'PR Review'",
        "description: >-",
        "  Reviews pull requests for",
        "  correctness and security.",
        "---",
        "# Ignored fallback",
      ].join("\n"),
    );

    expect(parsed).toEqual({
      normalizedName: "pr-review",
      description: "Reviews pull requests for correctness and security.",
    });
  });

  it("falls back to the first heading and paragraph", () => {
    expect(
      parseSkillMarkdown(
        "shared/skills/SKILL.md",
        "# Release Audit\n\nChecks every release before publication.",
      ),
    ).toEqual({
      normalizedName: "release-audit",
      description: "Checks every release before publication.",
    });
  });
});
