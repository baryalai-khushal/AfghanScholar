"use client";
import { createContext, useContext, type ReactNode } from "react";
const SessionContext = createContext(false);
export const useSignedIn = () => useContext(SessionContext);
export function SessionContextProvider({ signedIn, children }: { signedIn: boolean; children: ReactNode }) {
  return <SessionContext.Provider value={signedIn}>{children}</SessionContext.Provider>;
}
