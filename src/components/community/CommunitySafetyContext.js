import { createContext } from "react";

// A standalone room must not expose posts until its owner’s preferences load.
export const CommunitySafetyContext = createContext({
  blocked: new Set(),
  ready: false,
  refresh: () => {},
});
