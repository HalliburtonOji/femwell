import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import { base44 } from "@/api/base44Client";
import { useAuth } from "@/lib/AuthContext";
import SavedItemCard from "@/components/saved/SavedItemCard";
import { ArrowLeft, Bookmark, BookMarked } from "lucide-react";
import { pickProfile } from "@/utils/userProfile";
import { parseSavedMeta } from "@/lib/savedItems";
import { completeSavedReceipt } from "@/lib/savedReceipt";
import { withTimeout } from "@/utils/safeEntity";
import { readExportRows } from "@/utils/readExportRows";
import { useInRouterContext, useLocation, useNavigate, useNavigationType } from "react-router-dom";

import { mediaDirectoryParams, returnToLifestyleSource } from "@/lib/lifestyleAppearance";
import { mergeSavedCollections, readOwnerSavedRows, resolveLifestyleKeeps } from "@/lib/savedCollections";
export { savedReturnRoute, mergeSavedCollections } from "@/lib/savedCollections";

const BASE_TABS = [
  { id: "ADVICE",    label: "Advice"    },
  { id: "LIFESTYLE", label: "Lifestyle" },
  { id: "CONTENT",   label: "Sessions"  },
  { id: "PROGRAM",   label: "Programs"  },
  { id: "JOURNAL",   label: "Journal"   },
];

const card = {
  backgroundColor: "#fff", border: "1px solid #e6e3dc",
  borderRadius: "20px", boxShadow: "0 8px 28px rgba(58,46,57,.05)",
};
const sLabel = {
  fontSize: "0.6rem", fontWeight: 600, textTransform: "uppercase",
  letterSpacing: "0.12em", color: "var(--mauve)", };

function ownerSnapshot(ownerId) {
  return { ownerId, rows: [], profile: null, resolutions: new Map(), deletedRows: new Set(), pendingRemovalIds: new Map(), pendingRemovalRows: new Map(), removedProfileKeeps: new Map(), profileMutation: 0 };
}
function survivingProfile(profile, snapshot) {
  if (!profile) return null;
  const removed = snapshot.removedProfileKeeps.get(profile.id);
  return removed ? { ...profile, saved_item_ids: (profile.saved_item_ids || []).filter(id => !removed.has(id)) } : profile;
}
function isOwnedKeepProfile(profile, id, ownerId) {
  return completeSavedReceipt(profile) && profile.id === id && profile.user_id === ownerId
    && Array.isArray(profile.saved_item_ids) && completeSavedReceipt(profile.saved_item_ids)
    && profile.saved_item_ids.every(value => typeof value === "string" && value.trim());
}
function confirmedKeepRemoval(profile, id, ownerId, intendedIds) {
  if (!isOwnedKeepProfile(profile, id, ownerId)) return null;
  const actual = [...profile.saved_item_ids].sort(), intended = [...intendedIds].sort();
  if (actual.length !== intended.length || actual.some((value, index) => value !== intended[index])) return null;
  // Event consumers need only this narrow, confirmed collection snapshot.
  return { id, user_id: ownerId, saved_item_ids: [...profile.saved_item_ids] };
}

export default function Saved() {
  const routed = useInRouterContext();
  return routed ? <RoutedSaved /> : <StandaloneSaved />;
}
function StandaloneSaved() {
  const [search, setSearch] = useState(window.location.search);
  const navigate = href => {
    if (!href.startsWith("/Saved?")) return window.location.assign(href);
    window.history.replaceState(window.history.state, "", href);
    setSearch(window.location.search);
  };
  return <SavedPage search={search} navigate={navigate} />;
}
function RoutedSaved() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { pathname, search, hash, state } = useLocation();
  const returning = useNavigationType() === "POP";
  if (!user?.id) return <p role="status">Sign in to open your saves.</p>;
  const remember = event => {
    if (event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    const link = event.target.closest("a[data-saved-item]");
    if (link) navigate(pathname + search + hash, {
      replace: true, preventScrollReset: true,
      state: { ...state, savedReturn: { ownerId: user.id, id: link.dataset.savedItem, scroll: window.scrollY } },
    });
  };
  return <SavedPage key={user.id} ownerId={user.id} search={search} hash={hash} navigate={navigate} state={state} remember={remember}
    restore={returning && state?.savedReturn?.ownerId === user.id ? state.savedReturn : null} />;
}
function SavedPage({ search, hash = "", navigate, state, remember, restore, ownerId }) {
  const params = new URLSearchParams(search);
  const fromWatch = params.get("from") === "watch-listen";
  const watchParams = fromWatch ? mediaDirectoryParams(params) : null;
  if (state?.watchOwner && state.watchOwner !== ownerId) watchParams?.delete("item");
  const watchDestination = watchParams?.size ? "/WatchListen?" + watchParams : "/WatchListen";
  const returnToMain = params.get("from") === "lifestyle-main";
  const fromPreview = params.get("from") === "lifestyle-ideas" || (!params.has("from") && params.get("appearance") === "calm");
  const [user, setUser] = useState(null);
  const [items, setItems] = useState([]);
  const [errors, setErrors] = useState([]);
  const [removeError, setRemoveError] = useState("");
  const [removing, setRemoving] = useState(null);
  const removingRef = useRef(false);
  const generation = useRef(0);
  const confirmed = useRef(null);
  const requested = params.get("tab")?.toUpperCase();
  const tab = BASE_TABS.some(item => item.id === requested) || requested === "EVENT" ? requested : "ADVICE";
  const chooseTab = id => {
    params.set("tab", id);
    navigate(`/Saved?${params}${hash}`, { replace: true, state: { ...state, savedReturn: null } });
  };
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    const request = ++generation.current;
    setLoading(true); setErrors([]);
      try {
        const currentUser = await withTimeout(base44.auth.me({ fresh: true }), 4000, "Account");
        if (request !== generation.current) return;
        if (!completeSavedReceipt(currentUser) || !currentUser.id || (ownerId && ownerId !== currentUser.id)) throw new Error("No authenticated owner");
        if (confirmed.current?.ownerId !== currentUser.id) {
          confirmed.current = ownerSnapshot(currentUser.id);
          removingRef.current = false;
          setItems([]); setRemoveError(""); setRemoving(null);
        }
        const snapshot = confirmed.current;
        setUser(currentUser);
        const profileReadVersion = snapshot.profileMutation;
        const [savedRead, profileRead] = await Promise.allSettled([
          readOwnerSavedRows(currentUser.id),
          readExportRows("UserProfile", currentUser.id),
        ]);
        if (request !== generation.current) return;
        const messages = [];
        if (savedRead.status === "rejected") messages.push("Some saves couldn’t load.");
        const profileComplete = profileRead.status === "fulfilled" && Array.isArray(profileRead.value) && completeSavedReceipt(profileRead.value) &&
          profileRead.value.every(row => completeSavedReceipt(row) && row.id && row.user_id === currentUser.id &&
            (row.saved_item_ids === undefined || isOwnedKeepProfile(row, row.id, currentUser.id)));
        if (!profileComplete) messages.push("Your Lifestyle keeps couldn’t load.");
        if (profileComplete) {
          // A successful read started after an acknowledgement is fresh authority: the
          // same reference may legitimately have been re-added elsewhere. Earlier reads
          // and failed reads must still respect acknowledgements newer than their start.
          for (const [profileId, removed] of snapshot.removedProfileKeeps) {
            for (const [id, version] of removed) if (version <= profileReadVersion) removed.delete(id);
            if (!removed.size) snapshot.removedProfileKeeps.delete(profileId);
          }
        }
        // Absence is authoritative only after a complete successful scan. A failed later
        // page still contributes its confirmed physical rows, without losing older known ones.
        const partial = Array.isArray(savedRead.reason?.partialRows) ? savedRead.reason.partialRows : [];
        const candidates = savedRead.status === "fulfilled" ? savedRead.value : [...snapshot.rows, ...partial];
        const saved = [...new Map(candidates.filter(row => row?.id && row.user_id === currentUser.id && !snapshot.deletedRows.has(row.id)).map(row => [row.id, row])).values()];
        const profile = survivingProfile(profileComplete
          ? pickProfile(profileRead.value.filter(row => row?.user_id === currentUser.id)) : snapshot.profile, snapshot);
        const physicalIds = saved.filter(row => row.item_type === "LIFESTYLE" && parseSavedMeta(row)?.kind !== "sky-lesson")
          .map(row => row.item_id);
        const already = new Set([...physicalIds, ...saved.filter(row => parseSavedMeta(row)?.kind === "sky-lesson").map(row => row.item_id)]);
        const profileIds = (profile?.saved_item_ids || []).filter(id => !already.has(id));
        const active = () => request === generation.current;
        const resolutions = await resolveLifestyleKeeps(currentUser.id, [...physicalIds, ...profileIds], { active });
        if (!active()) return;
        for (const [id, result] of resolutions) {
          if (result.error && !result.blocked && snapshot.resolutions.get(id)?.item) {
            resolutions.set(id, { error: true, item: snapshot.resolutions.get(id).item });
          }
        }
        const verified = await withTimeout(base44.auth.me({ fresh: true }), 4000, "Account");
        if (request !== generation.current) return;
        if (!completeSavedReceipt(verified) || verified.id !== currentUser.id) throw new Error("Account changed");
        // An acknowledged removal can finish while a refresh is in flight. Apply its
        // owner-local tombstones again so neither failed nor stale read-back revives it.
        snapshot.rows = saved.filter(row => !snapshot.deletedRows.has(row.id));
        snapshot.profile = survivingProfile(profile, snapshot);
        snapshot.resolutions = resolutions;
        setItems(mergeSavedCollections(snapshot.rows, snapshot.profile, resolutions)); setErrors(messages);
      } catch {
        if (request === generation.current) {
          confirmed.current = null;
          removingRef.current = false;
          setRemoving(null);
          setUser(null);
          setItems([]);
          setErrors(["Your saves couldn’t open. Sign in, or try again."]);
        }
      } finally {
        if (request === generation.current) setLoading(false);
      }
  }, [ownerId]);
  useLayoutEffect(() => { load(); return () => { generation.current++; confirmed.current = null; removingRef.current = false; }; }, [load]);
  useLayoutEffect(() => {
    const refresh = event => {
      if (event.type === "pageshow" && !event.persisted) return;
      if (document.visibilityState === "visible") load();
    };
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("pageshow", refresh);
    return () => {
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("pageshow", refresh);
    };
  }, [load]);

  const tabs = useMemo(() => {
    const extra = tab === "EVENT" || items.some((item) => item.item_type === "EVENT") ? [{ id: "EVENT", label: "Events" }] : [];
    return [...BASE_TABS, ...extra];
  }, [items, tab]);

  const visibleItems = useMemo(() => items.filter(item => item.item_type === tab), [items, tab]);
  const results = useRef(null);
  const category = useRef(null);
  const focusAfterRemoval = useRef(null);
  const restored = useRef(false);
  useLayoutEffect(() => {
    if (loading || !restore?.id || restored.current) return;
    const link = Array.from(results.current?.querySelectorAll("a[data-saved-item]") || [])
      .find(node => node.dataset.savedItem === restore.id);
    if (link) {
      restored.current = true;
      if (Number.isFinite(restore.scroll)) window.scrollTo(0, restore.scroll);
      link.focus({ preventScroll: true });
    } else if (!errors.length) {
      restored.current = true;
      category.current?.focus({ preventScroll: true });
    }
  }, [loading, restore, tab, errors]);

  useLayoutEffect(() => {
    if (loading || removing || focusAfterRemoval.current === null) return;
    const index = focusAfterRemoval.current;
    focusAfterRemoval.current = null;
    const cards = results.current?.children;
    const next = cards?.[Math.min(index, cards.length - 1)]?.querySelector("button");
    (next || category.current)?.focus({ preventScroll: true });
  }, [loading, removing, visibleItems]);

  const removeItem = async (item) => {
    if (!user?.id || removingRef.current || item.user_id !== user.id) return;
    const snapshot = confirmed.current;
    if (snapshot?.ownerId !== user.id) return;
    const stillOwner = () => confirmed.current === snapshot;
    const assertOwner = async () => {
      if (!stillOwner()) throw new Error("Account changed");
      const account = await withTimeout(base44.auth.me({ fresh: true }), 4000, "Account");
      if (!completeSavedReceipt(account) || account.id !== snapshot.ownerId || !stillOwner()) throw new Error("Account changed");
    };
    const removal = {};
    const removalKey = JSON.stringify([item.item_type, item.item_id || item.id]);
    const attempts = snapshot.pendingRemovalRows.get(removalKey) || new Map();
    snapshot.pendingRemovalRows.set(removalKey, attempts);
    let acknowledgedProfile = null;
    removingRef.current = removal; setRemoving(item.id); setRemoveError("");
    try {
      await assertOwner();
      const candidates = new Map([...(item._savedRecords || []), ...attempts.values()].map(record => [record.id, record]));
      for (const record of candidates.values()) {
        await assertOwner();
        if (record.user_id !== snapshot.ownerId) throw new Error("Owner changed");
        if (snapshot.deletedRows.has(record.id)) continue;
        let needsDelete = true;
        if (attempts.has(record.id)) {
          const before = await withTimeout(base44.entities.SavedItems.filter({ id: record.id, user_id: snapshot.ownerId }, undefined, 1));
          await assertOwner();
          if (!Array.isArray(before) || !completeSavedReceipt(before) || before.length > 1 ||
              before.some(row => !completeSavedReceipt(row) || row.id !== record.id || row.user_id !== snapshot.ownerId)) throw new Error("Save removal not confirmed");
          needsDelete = before.length > 0;
        } else {
          attempts.set(record.id, record); // A failed request may still have deleted the row.
        }
        if (needsDelete) {
          const deleted = await withTimeout(base44.entities.SavedItems.delete(record.id));
          if (deleted != null && !completeSavedReceipt(deleted)) throw new Error("Save removal not confirmed");
        }
        await assertOwner();
        const surviving = await withTimeout(base44.entities.SavedItems.filter({ id: record.id, user_id: snapshot.ownerId }, undefined, 1));
        await assertOwner();
        if (!Array.isArray(surviving) || !completeSavedReceipt(surviving) || surviving.length) throw new Error("Save removal not confirmed");
        attempts.delete(record.id);
        // Record each acknowledgement, not only the final all-or-nothing UI outcome.
        snapshot.deletedRows.add(record.id);
        snapshot.rows = snapshot.rows.filter(row => row.id !== record.id);
        // A later retry may have only the profile reference or surviving duplicate.
        // Keep earlier delete acknowledgements for this logical save until we can
        // publish the complete removal to other mounted collection consumers.
        const pendingIds = snapshot.pendingRemovalIds.get(removalKey) || new Set();
        pendingIds.add(record.id); snapshot.pendingRemovalIds.set(removalKey, pendingIds);
      }
      await assertOwner();
      if (item._profileId) {
        const profiles = await withTimeout(base44.entities.UserProfile.filter({ user_id: snapshot.ownerId }));
        await assertOwner();
        const ownerProfile = Array.isArray(profiles) && completeSavedReceipt(profiles) &&
          profiles.find(row => row?.id === item._profileId && row.user_id === snapshot.ownerId);
        if (!isOwnedKeepProfile(ownerProfile, item._profileId, snapshot.ownerId)) throw new Error("Profile unavailable");
        const intendedIds = ownerProfile.saved_item_ids.filter(id => id !== item.item_id);
        await assertOwner();
        const updated = await withTimeout(base44.entities.UserProfile.update(ownerProfile.id, { saved_item_ids: intendedIds }));
        await assertOwner();
        if (updated != null && !completeSavedReceipt(updated)) throw new Error("Profile removal not confirmed");
        acknowledgedProfile = confirmedKeepRemoval(updated, ownerProfile.id, snapshot.ownerId, intendedIds);
        if (!acknowledgedProfile) {
          const readBack = await withTimeout(base44.entities.UserProfile.filter({ id: ownerProfile.id, user_id: snapshot.ownerId }, undefined, 1));
          await assertOwner();
          acknowledgedProfile = Array.isArray(readBack) && completeSavedReceipt(readBack) && readBack.length === 1
            ? confirmedKeepRemoval(readBack[0], ownerProfile.id, snapshot.ownerId, intendedIds) : null;
        }
        if (!acknowledgedProfile) throw new Error("Profile removal not confirmed");
        const removed = snapshot.removedProfileKeeps.get(ownerProfile.id) || new Map();
        removed.set(item.item_id, ++snapshot.profileMutation); snapshot.removedProfileKeeps.set(ownerProfile.id, removed);
        snapshot.profile = survivingProfile({ ...snapshot.profile, ...acknowledgedProfile }, snapshot);
      }
      await assertOwner();
      focusAfterRemoval.current = visibleItems.findIndex(entry => entry.id === item.id);
      setItems(current => current.filter(entry => entry.id !== item.id));
      window.dispatchEvent(new CustomEvent("fw_sky_lesson_saved", { detail: {
        ownerId: snapshot.ownerId, itemId: item.item_id,
        removedSavedRecordIds: [...(snapshot.pendingRemovalIds.get(removalKey) || [])],
        ...(acknowledgedProfile ? { profile: acknowledgedProfile } : {}),
      } }));
      snapshot.pendingRemovalIds.delete(removalKey);
    } catch {
      if (!stillOwner()) return;
      setRemoveError("That save couldn’t be removed completely. Try again.");
      await load(); // Read back any successful part; never restore a row already removed remotely.
    } finally {
      if (removingRef.current === removal) { removingRef.current = false; if (stillOwner()) setRemoving(null); }
    }
  };

  return (
    <div className="min-h-screen pb-28 fw-calm-saved" style={{ backgroundColor: "#f5f4f1" }}>
      <style>{`.fw-calm-saved .fw-calm-saved-head{position:relative;overflow:hidden}.fw-calm-saved .fw-calm-saved-head:after{content:"";position:absolute;right:-15px;top:-45px;width:160px;height:190px;background:url('/images/flora-dream/specimen-forget-me-not-v2.webp') right top/contain no-repeat;opacity:.24;mask-image:linear-gradient(90deg,transparent,#000 50%);pointer-events:none}.fw-calm-saved .fw-display{font:400 clamp(48px,13vw,62px)/1 Ephesis,cursive!important;color:#7a1a12!important;text-shadow:none!important}.fw-calm-saved .fw-calm-saved-tabs{display:flex;flex-wrap:wrap;gap:8px}.fw-calm-saved .fw-calm-saved-tabs button{min-height:44px}.fw-calm-saved .fw-saved-message button{min-height:44px;color:#51444e;font-weight:700;text-decoration:underline}.fw-calm-saved .fw-saved-message{overflow-wrap:anywhere;color:#51444e;font:500 15px/1.5 system-ui}.fw-calm-saved :is(button,a):focus-visible{outline:3px solid #8ba5b2;outline-offset:3px}`}</style>
      <div className="mx-auto max-w-4xl px-4 pt-12 md:px-6">
        {(fromWatch || returnToMain || fromPreview) && <button type="button"
          onClick={() => returnToLifestyleSource(navigate, fromWatch && state?.watchOwner !== ownerId ? null : state,
            fromWatch ? watchDestination : returnToMain ? "/Lifestyle?section=yours" : "/CalmLifestyleDemo?section=yours")}
          style={{display:"inline-flex",alignItems:"center",gap:8,minHeight:44,marginBottom:12,padding:"8px 15px",border:"1px solid #e6e3dc",borderRadius:999,background:"#fff",color:"#51444e",font:"700 14px system-ui"}}>
          <ArrowLeft size={17}/> {fromWatch ? "Back to Listen & watch" : "Back to Yours"}
        </button>}

        <div className="fw-calm-saved-head" style={{ ...card, padding: "20px", marginBottom: "16px" }}>
          <p style={{ ...sLabel, marginBottom: "8px",color:"#4e6973",fontSize:12 }}>Your library</p>
          <h1 className="fw-display">
            Saved
          </h1>
          <p style={{ fontSize:15, fontFamily:"system-ui",fontWeight:500, color:"#51444e", marginTop:"6px" }}>
            Good things, still here when you want them.
          </p>
        </div>

        <div className="fw-calm-saved-tabs" role="group" aria-label="Saved categories" style={{ marginBottom: "16px" }}>
          {tabs.map((item) => (
            <button key={item.id} type="button" ref={tab === item.id ? category : null} aria-pressed={tab === item.id} onClick={() => chooseTab(item.id)}
              style={{
                borderRadius: "9999px", padding: "10px 16px", minHeight:44,
                fontSize: 14, fontWeight: 600, whiteSpace: "nowrap", cursor: "pointer",
                border: "1px solid #e6e3dc",
                backgroundColor: tab === item.id ? "#51444e" : "#fff",
                color: tab === item.id ? "white" : "#51444e"
              }}>
              {item.label}
            </button>
          ))}
        </div>

        {loading && <p role="status" className="fw-saved-message">Opening your saves…</p>}
        {errors.length > 0 && <div role="alert" className="fw-saved-message" style={{ ...card, padding: 16, marginBottom: 16 }}>{errors.map(message => <p key={message}>{message}</p>)}<button onClick={load}>Try again</button></div>}
        {!loading && removeError && <p className="fw-saved-message" role="alert">{removeError}</p>}
        {!loading && visibleItems.length === 0 && errors.length === 0 ? (
          <div className="fw-saved-message" style={{ ...card, padding: "40px 20px", textAlign: "center", marginTop: "8px" }}>
            <div style={{
              width: "48px", height: "48px", borderRadius: "14px",
              backgroundColor: "var(--rose-dust-subtle)",
              display: "flex", alignItems: "center", justifyContent: "center",
              margin: "0 auto 16px"
            }}>
              <Bookmark className="w-5 h-5" style={{ color: "var(--rose-dust)" }} />
            </div>
            <p style={{ fontSize: "15px", fontWeight: 600 }}>Nothing saved here yet</p>
            <p style={{ fontSize: "14px", marginTop: "4px" }}>
              {tab === "LIFESTYLE"
                ? (<><BookMarked className="w-3.5 h-3.5" style={{ display: "inline", verticalAlign: "-2px", marginRight: 4 }} aria-hidden="true" />Tap the bookmark on a read, listen or watch to keep it here.</>)
                : "When you save something around the app, it appears here."}
            </p>
          </div>
        ) : !loading && (
          <div className="grid gap-4" ref={results} onClickCapture={remember}>
            {visibleItems.map((item) => (
              <div key={item.id} aria-busy={removing === item.id} style={removing === item.id ? { pointerEvents: "none", opacity: 0.7 } : undefined}>
                {item._href ? <SavedItemCard item={item} onRemove={removeItem} user={user} disabled={!!removing} calm returnToMain={returnToMain} fromPreview={fromPreview} watchParams={watchParams} /> : <div className="fw-saved-message" style={{ ...card, padding: 16 }}><h3>{item.title}</h3>{item.preview_text && <p>{item.preview_text}</p>}<p role={item._unavailable?.includes("couldn’t") ? "alert" : undefined}>{item._unavailable || "The original link isn’t available."}</p><div style={{ display: "flex", gap: 16 }}><button onClick={load}>Try again</button><button onClick={() => removeItem(item)} disabled={!!removing}>Remove this save</button></div></div>}
                {removing === item.id && <p role="status">Removing this save…</p>}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
