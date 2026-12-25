import React from "react";
import { T, SERIF } from "@/components/journal/Editorial";
import { OXBLOOD } from "@/components/brand/SliderKit";
import { CoverCard } from "@/components/brand/expandCards";
import { Link, useInRouterContext, useLocation, useNavigate } from "react-router-dom";

function RoutedTopicRoom({ room, topics, Component }) {
  const { pathname, search, state } = useLocation();
  const origin = state?.goodLifeReturn;
  const topic = new URLSearchParams(search).get("topic") ??
    (pathname === `/${room}` && origin?.room === room ? origin.topic : undefined);
  return <Component initialTopic={topics.find(item => item.key === topic) || topics[0]} />;
}

// Full rooms can also be mounted without a router for the standalone previews.
export function GoodLifeTopicRoom({ room, topics, Component }) {
  return useInRouterContext()
    ? <RoutedTopicRoom room={room} topics={topics} Component={Component} />
    : <Component initialTopic={topics[0]} />;
}

function RoutedGoodLifeLink({ href, children, onClick, ...props }) {
  const location = useLocation();
  const navigate = useNavigate();
  const origin = location.state?.goodLifeReturn;
  const returning = href === "/Lifestyle?section=good" && location.key !== "default" && origin?.room &&
    location.pathname === `/${origin.room}` && ["/Lifestyle", "/LifestyleElite", "/CalmLifestyleDemo"].includes(origin.source);
  const destination = returning
    ? `${origin.source}?${new URLSearchParams({ section: "good", room: origin.room, topic: origin.topic || "all" })}`
    : href;
  const follow = event => {
    onClick?.(event);
    if (!returning || event.defaultPrevented || event.button || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey ||
      (props.target && props.target !== "_self")) return;
    event.preventDefault();
    navigate(-1);
  };
  return <Link to={destination} onClick={follow} {...props}>{children}</Link>;
}

// Keep the exact link destination while letting routed rooms retain the app shell.
// Standalone previews/tests and genuine external publisher links remain anchors.
export function GoodLifeRouteLink({ href, children, ...props }) {
  const routed = useInRouterContext();
  const internal = typeof href === "string" && href.startsWith("/") && !href.startsWith("//");
  return routed && internal
    ? <RoutedGoodLifeLink href={href} {...props}>{children}</RoutedGoodLifeLink>
    : <a href={href} {...props}>{children}</a>;
}

// Stable component identities keep focus and scroll position when a room choice changes.
export function GoodLifeSection({ Icon, title, sub, accent, children }) {
  return <section className="fw-good-section" style={{ marginTop: 26 }}>
    <div style={{ display: "flex", alignItems: "center", gap: 8, margin: "0 2px 4px" }}>
      <span style={{ width: 30, height: 30, borderRadius: 9, background: `${accent}1F`, display: "grid", placeItems: "center", flexShrink: 0 }}><Icon size={16} color={accent} /></span>
      <div style={{ fontFamily: SERIF, fontStyle: "italic", fontSize: 20, fontWeight: 600, color: OXBLOOD }}>{title}</div>
    </div>
    {sub && <p style={{ fontFamily: SERIF, fontSize: 15, color: T.inkSoft, lineHeight: 1.5, margin: "0 2px 12px" }}>{sub}</p>}
    {children}
  </section>;
}

export function GoodLifeShelf({ cards, empty, onOpen, room }) {
  if (!cards.length) return empty ? <p style={{ fontFamily: SERIF, fontStyle: "italic", fontSize: 14, color: T.muted, margin: "0 2px" }}>{empty}</p> : null;
  return <div className={`fw-good-shelf fw-${room}-shelf`} style={{ display: "flex", gap: 12, overflowX: "auto", padding: "2px 0 8px 16px", margin: "0 -16px", scrollbarWidth: "none", WebkitMaskImage: "linear-gradient(90deg, #000 0, #000 calc(100% - 26px), transparent 100%)", maskImage: "linear-gradient(90deg, #000 0, #000 calc(100% - 26px), transparent 100%)" }}>
    {cards.map(it => <div key={it.id} style={{ flex: "0 0 89vw", maxWidth: 400 }}><CoverCard item={it} compact presentation="folio" onOpen={() => onOpen(it)} /></div>)}
  </div>;
}
