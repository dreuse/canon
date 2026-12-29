import { useEffect } from "react";
import useCurrentTeam from "./useCurrentTeam";
import usePolicy from "./usePolicy";
import useStores from "./useStores";

/**
 * Hook that loads the labels of the workspace, if the user may see them.
 *
 * @returns the labels store.
 */
export function useLabels() {
  const { labels } = useStores();
  const team = useCurrentTeam({ rejectOnEmpty: false });
  const { listLabels } = usePolicy(team);

  useEffect(() => {
    if (listLabels) {
      void labels.load();
    }
  }, [labels, listLabels]);

  return labels;
}
