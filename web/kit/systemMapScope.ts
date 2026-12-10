import type { SystemMap } from "../../src/kit/architectureVisuals.ts";
import { indexById } from "./indexById.ts";

type MapNode = SystemMap["nodes"][number];
type MapEdge = SystemMap["edges"][number];

export interface MapNeighbor {
  node: MapNode;
  links: MapEdge[];
}

/** Membership follows the selected boundary; edges internal to it stay out of the neighborhood. */
export function systemMapScope(map: SystemMap, selected: MapNode) {
  const nodes = indexById(map.nodes);
  const pathOf = (node: MapNode) => {
    const path = [node];
    while (path[0]?.parent) {
      const parent = nodes.get(path[0].parent);
      if (!parent) {
        break;
      }
      path.unshift(parent);
    }
    return path;
  };
  const paths = new Map(map.nodes.map((node) => [node.id, pathOf(node)]));
  const isInside = (id: string) => paths.get(id)?.some((node) => node.id === selected.id);
  const path = paths.get(selected.id) ?? [selected];
  const incoming = new Map<string, MapNeighbor>();
  const outgoing = new Map<string, MapNeighbor>();
  for (const link of map.edges) {
    const fromInside = isInside(link.from);
    const toInside = isInside(link.to);
    if (fromInside === toInside) {
      continue;
    }
    const neighborPath = paths.get(fromInside ? link.to : link.from);
    const peer = neighborPath?.find((node, index) => node.id !== path[index]?.id) ?? neighborPath?.at(-1);
    if (!peer) {
      continue;
    }
    const direction = fromInside ? outgoing : incoming;
    const group = direction.get(peer.id) ?? { node: peer, links: [] };
    group.links.push(link);
    direction.set(peer.id, group);
  }
  return {
    path,
    children: map.nodes.filter((node) => node.parent === selected.id),
    peers: map.nodes.filter((node) => node.parent === selected.parent),
    incoming: [...incoming.values()],
    outgoing: [...outgoing.values()],
  };
}
