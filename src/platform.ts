import { isTauri } from "./mockData";

/**
 * Whether Services and Startup apps can only be looked at. Changing them isn't implemented, so the
 * Windows app, which lists real entries, doesn't offer actions that would only pretend to work.
 */
export const isReadOnlyList = () => isTauri() && navigator.userAgent.includes("Windows");
