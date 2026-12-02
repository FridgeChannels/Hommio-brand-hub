import type { Actor, Channel } from "../hommio/brand-console.js";
import { brandView, setTracking, type Workspace } from "./workflows.js";

export function openTracking(workspace: Workspace, channel: Channel) {
  const view = brandView(workspace, channel);
  return {
    channel: view.channel,
    label: channel === "amazon" ? "Attribution tag" : "UTM",
    value: view.tracking,
    editable: view.trackingEditable,
  };
}

export function updateTracking(workspace: Workspace, channel: Channel, tag: string, actor: Actor): Workspace {
  return setTracking(workspace, channel, tag, actor);
}
