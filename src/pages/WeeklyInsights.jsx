import { Navigate, useLocation } from "react-router-dom";
import { createPageUrl } from "@/utils";

export default function WeeklyInsights() {
  const { search, hash, state } = useLocation();
  return <Navigate replace to={{ pathname: createPageUrl("Pulse"), search, hash }} state={state} />;
}
