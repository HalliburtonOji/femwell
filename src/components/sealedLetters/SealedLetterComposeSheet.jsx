import { useAuth } from "@/lib/AuthContext";
import SealedLetterCompose from "@/components/journal/sealed/SealedLetterCompose";

// Community opens the same encrypted composer without leaving its current view.
export default function SealedLetterComposeSheet({ open, onClose, onSealed, restoreFocus }) {
  const { user } = useAuth();
  if (!open) return null;
  return <SealedLetterCompose user={user} onClose={onClose} onSealed={onSealed} restoreFocus={restoreFocus} />;
}
