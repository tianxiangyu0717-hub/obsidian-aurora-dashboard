interface GalaxyLayoutNode {
  id: string;
}

interface GalaxyLayoutLink {
  source: string;
  target: string;
}

interface GalaxyPosition {
  x: number;
  y: number;
  z: number;
}

export interface GalaxyNodePosition extends GalaxyPosition {
  group: number;
  color: string;
}

export interface GalaxyGroup extends GalaxyPosition {
  radius: number;
  size: number;
  color: string;
}

const palette = [
  "#8fc9ff", "#f5a4c6", "#a8edcf", "#f5d18c", "#b9a4ff",
  "#83e4ed", "#f5a698", "#a2b2ff", "#d8e9a1"
];
const goldenAngle = Math.PI * (3 - Math.sqrt(5));
export const isolatedGalaxyColor = "#8a95ad";
export const allGalaxies = -2;
export const isolatedGalaxy = -1;

type Adjacency = Map<number, number>[];

function addWeight(weights: Map<number, number>, key: number, weight: number): void {
  weights.set(key, (weights.get(key) ?? 0) + weight);
}

function strengthsOf(adjacency: Adjacency): number[] {
  return adjacency.map((neighbors) => {
    let strength = 0;
    for (const weight of neighbors.values()) strength += weight;
    return strength;
  });
}

// Move nodes to improve modularity, then repeat on the weighted graph of
// communities. A group's diagonal retains its internal edge weight.
function findCommunities(adjacency: Adjacency): number[] {
  let membership = adjacency.map((_, index) => index);
  let strengths = strengthsOf(adjacency);
  const totalWeight = strengths.reduce((sum, strength) => sum + strength, 0);
  if (totalWeight === 0) return membership;

  for (let level = 0; level < 12; level += 1) {
    const volumes = strengths.slice();
    const community = adjacency.map((_, index) => index);
    const order = community.slice().sort((a, b) => strengths[b]! - strengths[a]! || a - b);

    for (let pass = 0; pass < 30; pass += 1) {
      let moves = 0;
      for (const node of order) {
        const strength = strengths[node]!;
        if (!strength) continue;
        const current = community[node]!;
        const neighborWeights = new Map<number, number>();
        for (const [neighbor, weight] of adjacency[node]!) {
          if (neighbor !== node) addWeight(neighborWeights, community[neighbor]!, weight);
        }
        const currentVolume = volumes[current]! - strength;
        volumes[current] = currentVolume;
        const penalty = strength / totalWeight;
        let best = current;
        let bestScore = (neighborWeights.get(current) ?? 0) - currentVolume * penalty;
        for (const [candidate, weight] of neighborWeights) {
          const score = weight - volumes[candidate]! * penalty;
          if (score > bestScore + 1e-10) {
            best = candidate;
            bestScore = score;
          }
        }
        community[node] = best;
        volumes[best] = volumes[best]! + strength;
        if (best !== current) moves += 1;
      }
      if (moves === 0) break;
    }

    const labels = new Map<number, number>();
    const compact = community.map((group) => {
      if (!labels.has(group)) labels.set(group, labels.size);
      return labels.get(group)!;
    });
    if (labels.size === adjacency.length) break;
    membership = membership.map((group) => compact[group]!);
    const aggregated = Array.from({ length: labels.size }, () => new Map<number, number>());
    adjacency.forEach((neighbors, source) => {
      for (const [target, weight] of neighbors) {
        addWeight(aggregated[compact[source]!]!, compact[target]!, weight);
      }
    });
    adjacency = aggregated;
    strengths = strengthsOf(adjacency);
  }

  return membership;
}

export function createGalaxyLayout(
  inputNodes: readonly GalaxyLayoutNode[],
  links: readonly GalaxyLayoutLink[],
  randomFor: (id: string) => () => number
): {
  positions: Map<string, GalaxyNodePosition>;
  groups: GalaxyGroup[];
  extentX: number;
  extentY: number;
  isolatedCount: number;
} {
  const nodes = inputNodes.slice().sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  const indexById = new Map(nodes.map((node, index) => [node.id, index]));
  const adjacency = nodes.map(() => new Map<number, number>());
  // A reciprocal pair represents a single relationship for clustering.
  for (const link of links) {
    const source = indexById.get(link.source);
    const target = indexById.get(link.target);
    if (source === undefined || target === undefined || source === target) continue;
    adjacency[source]!.set(target, 1);
    adjacency[target]!.set(source, 1);
  }

  // Stable edge order keeps equal-gain decisions independent of input order.
  adjacency.forEach((neighbors, index) => {
    adjacency[index] = new Map([...neighbors].sort(([a], [b]) => a - b));
  });
  const partition = findCommunities(adjacency);
  const buckets = new Map<number, number[]>();
  const isolated: GalaxyLayoutNode[] = [];
  const internalDegrees = nodes.map((node, index) => {
    if (adjacency[index]!.size === 0) {
      isolated.push(node);
      return 0;
    }
    const group = partition[index]!;
    const members = buckets.get(group) ?? [];
    if (members.length === 0) buckets.set(group, members);
    members.push(index);
    let internalDegree = 0;
    for (const neighbor of adjacency[index]!.keys()) {
      if (partition[neighbor] === group) internalDegree += 1;
    }
    return internalDegree;
  });

  const clusters = [...buckets.values()].sort((a, b) => b.length - a.length);
  const positions = new Map<string, GalaxyNodePosition>();
  const groups: GalaxyGroup[] = [];
  const packing = createGalaxyPacking();
  let extentX = 85;
  let extentY = 60;

  clusters.forEach((members, group) => {
    const radius = 17 + Math.sqrt(members.length) * 7;
    const { x, y } = packing.place(radius);
    const z = Math.sin(group * goldenAngle) * 27;
    const color = palette[group % palette.length]!;
    groups.push({ x, y, z, radius, color, size: members.length });
    extentX = Math.max(extentX, Math.abs(x) + radius);
    extentY = Math.max(extentY, Math.abs(y) + radius);

    const orientation = group * goldenAngle + 0.3;
    const cos = Math.cos(orientation);
    const sin = Math.sin(orientation);
    members.sort((a, b) => internalDegrees[b]! - internalDegrees[a]! || a - b);
    members.forEach((nodeIndex, rank) => {
      const id = nodes[nodeIndex]!.id;
      const random = randomFor(id);
      const angle = rank * goldenAngle + (random() - 0.5) * 0.6;
      const radial = radius * Math.sqrt(rank / members.length) * (0.76 + random() * 0.24);
      const u = Math.cos(angle) * radial;
      const v = Math.sin(angle) * radial * 0.73;
      positions.set(id, {
        x: x + u * cos - v * sin,
        y: y + u * sin + v * cos,
        z: z + v * 0.3 + (random() - 0.5) * (8 + radial * 0.32),
        color,
        group
      });
    });
  });

  if (isolated.length) {
    extentX += 32;
    extentY += 32;
  }
  isolated.forEach(({ id }, index) => {
    const random = randomFor(id);
    const angle = 2 * Math.PI * index / isolated.length + (random() - 0.5) * 0.2;
    const distance = 0.86 + random() * 0.14;
    positions.set(id, {
      x: Math.cos(angle) * extentX * distance,
      y: Math.sin(angle) * extentY * distance,
      z: (random() - 0.5) * 44,
      color: isolatedGalaxyColor,
      group: isolatedGalaxy
    });
  });

  return { positions, groups, extentX, extentY, isolatedCount: isolated.length };
}

interface PackedGalaxy {
  x: number;
  y: number;
  radius: number;
}

function createGalaxyPacking(): {
  place: (radius: number) => Pick<PackedGalaxy, "x" | "y">;
} {
  const cellSize = 100;
  const gap = 36;
  const cells = new Map<string, PackedGalaxy[]>();
  let lastStep = 0;
  let placed = 0;

  function cellsFor(x: number, y: number, radius: number): string[] {
    const keys: string[] = [];
    for (let col = Math.floor((x - radius) / cellSize); col <= Math.floor((x + radius) / cellSize); col += 1) {
      for (let row = Math.floor((y - radius) / cellSize); row <= Math.floor((y + radius) / cellSize); row += 1) {
        keys.push(`${col}:${row}`);
      }
    }
    return keys;
  }

  return {
    place(radius) {
      // Later small groups continue outwards, keeping large sparse vaults fast.
      for (let step = placed < 24 ? 0 : lastStep + 1; ; step += 1) {
        const distance = 10 * Math.sqrt(step);
        const angle = step * goldenAngle;
        const x = 1.54 * distance * Math.cos(angle);
        const y = distance * Math.sin(angle);
        const keys = cellsFor(x, y, radius + gap / 2);
        const overlaps = keys.some((key) => cells.get(key)?.some((other) =>
          Math.hypot(x - other.x, y - other.y) < radius + other.radius + gap
        ));
        if (overlaps) continue;
        const group = { x, y, radius };
        for (const key of keys) {
          const cell = cells.get(key);
          if (cell) cell.push(group);
          else cells.set(key, [group]);
        }
        placed += 1;
        lastStep = Math.max(lastStep, step);
        return group;
      }
    }
  };
}
