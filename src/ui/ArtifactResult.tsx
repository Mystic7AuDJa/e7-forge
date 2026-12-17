import React from "react";
import type { HeroArtifact } from "../engine/artifact";
import { fmt } from "./components";

/** The artifact a result was solved with, why it was chosen, and whether it differs from the one equipped. */
export function ArtifactResult({ artifact, current }: { artifact: HeroArtifact & { note?: string }; current?: HeroArtifact }) {
  const same = current?.name === artifact.name;
  const stats = [artifact.atk && `Atk +${fmt(artifact.atk)}`, artifact.hp && `HP +${fmt(artifact.hp)}`, artifact.def && `Def +${fmt(artifact.def)}`].filter(Boolean).join(" · ");
  return (
    <div className="artifact-result">
      <span className="pill info">Artifact</span>
      <b>{artifact.name}</b>
      <span className="muted">+{artifact.level}{artifact.levelAssumed ? "?" : ""}{stats ? ` · ${stats}` : ""}</span>
      {!same && <span className="pill warn">{current ? `swap from ${current.name}` : "equip"}</span>}
      {artifact.note && <div className="muted artifact-note">{artifact.note}</div>}
    </div>
  );
}
