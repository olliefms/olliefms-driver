import { useEffect } from "react";

// Whether a form on screen holds something that going to another page would lose.

let forms = 0;
export const unsaved = (): boolean => forms > 0;

export function useUnsaved(changed: boolean) {
  useEffect(() => {
    if (!changed) return;
    forms += 1;
    return () => {
      forms -= 1;
    };
  }, [changed]);
}
