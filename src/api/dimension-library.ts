import { listDimensionDefs } from "../repositories/hommio-dimension.repo.js";
import { applyDimensionLibrary, type Workspace } from "../brand-console/workflows.js";

/** Campaign 和问卷的圈人名单以 hommio_dimension_def 为准。 */
export async function loadDimensionLibrary(workspace: Workspace): Promise<void> {
  applyDimensionLibrary(workspace, await listDimensionDefs());
}
