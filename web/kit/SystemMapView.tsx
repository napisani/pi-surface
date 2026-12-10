import { useMemo, useState } from "react";
import type { SystemMap } from "../../src/kit/architectureVisuals.ts";
import { indexById } from "./indexById.ts";
import css from "./SystemMapView.module.css";
import { systemMapScope, type MapNeighbor } from "./systemMapScope.ts";

type MapNode = SystemMap["nodes"][number];

function Connections({ label, neighbors, names, open }: { label: string; neighbors: MapNeighbor[]; names: ReadonlyMap<string, MapNode>; open(id: string): void }) {
  if (neighbors.length === 0) {
    return null;
  }
  return (
    <div className={css.connections} role="group" aria-label={label}>
      <div className={css.groupLabel}>{label}</div>
      {neighbors.map(({ node, links }) => (
        <div key={node.id} className={css.port}>
          <button type="button" className={css.neighbor} onClick={() => open(node.id)}>{node.label}</button>
          {links.length === 1 ? <p className={css.verb}>{links[0]?.label}</p> : null}
          {links.length > 1 || links[0]?.detail ? (
            <details className={css.bundle}>
              <summary>{links.length === 1 ? "Connection details" : `${links.length} connections`}</summary>
              <ul>
                {links.map((link, index) => <li key={`${link.from}-${link.to}-${index}`}>
                  <strong>{link.label}</strong><span>{names.get(link.from)?.label} → {names.get(link.to)?.label}</span>
                  {link.detail ? <p>{link.detail}</p> : null}
                </li>)}
              </ul>
            </details>
          ) : null}
        </div>
      ))}
    </div>
  );
}

export function SystemMapView({ map }: { map: SystemMap }) {
  const [selectedId, setSelectedId] = useState<string>();
  const nodes = useMemo(() => indexById(map.nodes), [map.nodes]);
  const roots = useMemo(() => map.nodes.filter((node) => node.parent === undefined), [map.nodes]);
  const selected = (selectedId === undefined ? undefined : nodes.get(selectedId)) ?? roots[0];
  const scope = useMemo(() => selected ? systemMapScope(map, selected) : undefined, [map, selected]);
  if (!selected || !scope) {
    return null;
  }
  return (
    <section className={css.view} aria-label="Expandable system map">
      <header className={css.header}>
        <div className={css.rail} role="group" aria-label="Top-level systems">
          {roots.map((node) => <button type="button" key={node.id} aria-pressed={scope.path[0]?.id === node.id} onClick={() => setSelectedId(node.id)}>{node.label}</button>)}
        </div>
        {scope.path.length > 1 ? (
          <nav className={css.path} aria-label="Module ancestry">
            {scope.path.slice(0, -1).map((node) => <button key={node.id} type="button" onClick={() => setSelectedId(node.id)}>{node.label}<span aria-hidden="true"> /</span></button>)}
            <span aria-current="location">{selected.label}</span>
          </nav>
        ) : null}
      </header>
      <div className={css.map} data-incoming={scope.incoming.length > 0} data-outgoing={scope.outgoing.length > 0}>
        <Connections key={`${selected.id}:in`} label="Incoming →" neighbors={scope.incoming} names={nodes} open={setSelectedId} />
        <div className={css.boundary} aria-label={`Inside ${selected.label}`}>
          <strong className={css.moduleTitle}>{selected.label}</strong>
          {selected.detail ? <p>{selected.detail}</p> : null}
          {scope.children.length ? (
            <div className={css.children} role="group" aria-label={`Modules inside ${selected.label}`}>
              {scope.children.map((child) => <button key={child.id} className={css.module} type="button" onClick={() => setSelectedId(child.id)}>{child.label}<span aria-hidden="true">›</span></button>)}
            </div>
          ) : null}
          {selected.record ? <p className={css.record}><strong>Record</strong> {selected.record}</p> : null}
          {selected.source ? <a className={css.source} href={selected.source.url} target="_blank" rel="noreferrer">{selected.source.label}</a> : null}
        </div>
        <Connections key={`${selected.id}:out`} label="→ Outgoing" neighbors={scope.outgoing} names={nodes} open={setSelectedId} />
      </div>
      {scope.path.length > 1 && scope.peers.length > 1 ? (
        <footer className={css.rail} role="group" aria-label="Sibling modules">
          {scope.peers.map((peer) => <button key={peer.id} type="button" aria-pressed={peer.id === selected.id} onClick={() => setSelectedId(peer.id)}>{peer.label}</button>)}
        </footer>
      ) : null}
    </section>
  );
}
