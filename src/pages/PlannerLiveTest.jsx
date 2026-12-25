// Signed-in clipboard preview with the account’s own planner data.
import Planner from "./Planner";
import { useAuth } from "@/lib/AuthContext";

export default function PlannerLiveTest() {
  const { user, isAuthenticated } = useAuth();
  if (!isAuthenticated || !user?.id) return <p role="status">Sign in to open your plan.</p>;
  return <Planner key={user.id} owner={user.id} shellVariant="clipboard" />;
}
