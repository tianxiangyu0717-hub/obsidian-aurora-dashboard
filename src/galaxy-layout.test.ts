import { describe, expect, it } from "vitest";
import { createGalaxyLayout, isolatedGalaxy } from "./galaxy-layout";

const random = () => () => 0.5;

function clique(prefix: string, size: number) {
  const nodes = Array.from({ length: size }, (_, index) => ({ id: `${prefix}${index}` }));
  const links = nodes.flatMap(({ id: source }, index) =>
    nodes.slice(index + 1).map(({ id: target }) => ({ source, target }))
  );
  return { nodes, links };
}

describe("Galaxy layout", () => {
  it("separates dense groups joined by bridges and identifies isolated notes", () => {
    const cliques = ["a", "b", "c"].map((prefix) => clique(prefix, 6));
    const nodes = [...cliques.flatMap((group) => group.nodes), { id: "isolated" }];
    const links = [
      ...cliques.flatMap((group) => group.links),
      { source: "a0", target: "b0" },
      { source: "b0", target: "c0" }
    ];
    const layout = createGalaxyLayout(nodes, links, random);
    expect(layout.groups.map((group) => group.size)).toEqual([6, 6, 6]);
    expect(layout.isolatedCount).toBe(1);
    expect(layout.positions.get("isolated")?.group).toBe(isolatedGalaxy);
    const groups = cliques.map(({ nodes: members }) =>
      new Set(members.map(({ id }) => layout.positions.get(id)?.group))
    );
    expect(groups).toEqual([new Set([0]), new Set([1]), new Set([2])]);
    expect(layout.positions.size).toBe(nodes.length);
    expect(layout.positions.get("a0")?.color).not.toBe(layout.positions.get("b0")?.color);
  });

  it("keeps reciprocal links, input order and missing endpoints from changing the groups", () => {
    const { nodes, links } = clique("a", 5);
    const other = clique("b", 5);
    nodes.push(...other.nodes);
    links.push(...other.links, { source: "a0", target: "b0" });
    const expected = createGalaxyLayout(nodes, links, random);
    const reordered = createGalaxyLayout(
      nodes.slice().reverse(),
      [
        ...links.slice().reverse(),
        ...links.map(({ source, target }) => ({ source: target, target: source })),
        { source: "a0", target: "missing" },
        { source: "a0", target: "a0" }
      ],
      random
    );
    expect(reordered).toEqual(expected);
  });

  it("packs many disconnected pairs with distinct non-overlapping centers", () => {
    const pairs = Array.from({ length: 40 }, (_, index) => clique(`${index}-`, 2));
    const layout = createGalaxyLayout(
      pairs.flatMap((pair) => pair.nodes),
      pairs.flatMap((pair) => pair.links),
      random
    );
    expect(layout.groups).toHaveLength(40);
    expect(layout.groups.every((group) => group.size === 2)).toBe(true);
    layout.groups.forEach((group, index) => {
      for (const other of layout.groups.slice(index + 1)) {
        expect(Math.hypot(group.x - other.x, group.y - other.y))
          .toBeGreaterThan(group.radius + other.radius);
      }
      expect(Math.abs(group.x) + group.radius).toBeLessThanOrEqual(layout.extentX);
      expect(Math.abs(group.y) + group.radius).toBeLessThanOrEqual(layout.extentY);
    });
  });

  it("keeps every note visible when the vault has no resolved links", () => {
    const layout = createGalaxyLayout([{ id: "a" }, { id: "b" }], [], random);
    expect(layout.groups).toEqual([]);
    expect(layout.isolatedCount).toBe(2);
    expect(layout.positions.get("a")?.group).toBe(isolatedGalaxy);
    expect(layout.positions.get("b")?.x).not.toBe(layout.positions.get("a")?.x);
    expect(createGalaxyLayout([], [], random).positions.size).toBe(0);
  });
});
