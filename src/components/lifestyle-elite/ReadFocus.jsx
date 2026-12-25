// ReadFocus — the bespoke §19 surface for the Read chip. Reader-forward editorial: continue-reading
// resumes in place first, then the day's editorial pick, her fresh reads (ranked by the feed —
// interests + history + phase), then stories & fiction. Deliberately ordered resume → today → fresh
// → fiction. Reads real state (what she's part-way through, her ranked feed). Tap → resumes /opens
// the exact reader in place. Reuses the real CoverCard reader in the cream design.
import React, { useState } from "react";
import { BookOpen, Flower2 } from "lucide-react";
import { CoverCard } from "@/components/brand/expandCards";
import { SERIF } from "@/components/journal/Editorial";
import { C } from "@/components/brand/cleanTokens";
import { Eyebrow, Title, Card as CleanCard, Summary, Foot } from "@/components/brand/cleanKit";
import { SelectedRoomDetail } from "./SelectedLifestyleHeader";
import { CalmFindRow, CalmMore } from "./CalmLifestyle";
import { firstSentences } from "./FocusedLifestyleSheet";
import { focusForOpen } from "./focusForOpen";
import { isCurrentEditorialNews } from "@/data/lifestyleEditorialDrafts";
import { isReviewedEditorial } from "@/lib/editorialRelease";

function ReadEditionChoice({ item, onOpen, onDetails, resume = false, compact = false, reason }) {
  if (!item) return null;
  const raw = item._raw || {};
  const archive = item.archived || /^FEMWELL_AI/i.test(String(raw.provider || ""));
  const markedNews = /NEWS/i.test(String(raw.content_type || "")) || (Array.isArray(raw.tags) && raw.tags.some(tag => String(tag).toLowerCase() === "news"));
  const draftType = markedNews ? "News" : /GUIDE/i.test(String(raw.content_type || "")) ? "Guide" : /STORY|FICTION/i.test(String(raw.content_type || "")) ? "Fiction" : "Essay";
  const kind = resume ? "Continue reading" : raw.release_href ? `Ideas original · ${draftType} · published` : raw.editorial_local ? `Ideas · ${draftType} · unreviewed` : archive ? "Archive · source check pending"
    : markedNews || /news/i.test(String(raw.provider || "") + String(raw.category || "")) ? "News & context"
    : /guide/i.test(String(raw.content_type || "") + String(raw.media_type || "")) ? "Useful guide"
    : /fiction|story/i.test(String(raw.content_type || "") + String(item.type || "")) ? "Story" : "Article";
  const line = firstSentences(item.subtitle || item.summary || "", 1);
  const source = raw.editorial_local ? raw.duration_label : item.sourceName || raw.source_name || raw.author_name;
  return <div className={`fw-read-edition${compact ? " fw-read-edition--compact" : ""}`}>
    <div className="fw-read-edition-kicker"><Flower2 size={15} aria-hidden="true"/><span>{kind}</span></div>
    {reason && <p className="fw-read-edition-reason">{reason}</p>}
    <h2>{item.title}</h2>
    <div className="fw-read-edition-bottom">
      {source && <span className="fw-read-edition-source">{source}</span>}
      <button className="fw-read-edition-open" data-fw-reading-id={item.id} aria-label={`${resume ? "Continue" : "Read"} ${item.title}`} onClick={event => {
        event.currentTarget.focus({ preventScroll: true });
        onOpen?.(item);
      }}>{resume ? "Continue" : "Read"} <span aria-hidden="true">→</span></button>
    </div>
    {line && !resume && <p className="fw-read-edition-standfirst">{line}</p>}
    {raw.release_href && <a className="fw-read-edition-details" href={raw.release_href}>Open published version</a>}
    {onDetails && <button className="fw-read-edition-details" data-fw-reading-id={item.id} onClick={event => {
      event.currentTarget.focus({ preventScroll: true });
      onDetails(item);
    }} aria-label={`Details & tools for ${item.title}`}>Details &amp; tools</button>}
  </div>;
}

function ReadIssueBrief({ item, onOpen, onDetails }) {
  const raw = item._raw || {};
  const news = /NEWS/i.test(String(raw.content_type || ""));
  const fiction = /STORY|FICTION/i.test(String(raw.content_type || ""));
  const essay = /ARTICLE/i.test(String(raw.content_type || ""));
  const typeLabel = raw.release_href
    ? `${fiction ? "Original fiction" : news ? "News" : essay ? "Essay" : "Practical guide"} · published original${fiction ? " · optional voice study" : ""}`
    : fiction ? "Original fiction · unreviewed · optional voice inside" : news ? "News draft · unreviewed" : essay ? "Essay draft · unreviewed" : "Practical guide · unreviewed";
  return <div className="fw-read-brief">
    <button className="fw-read-brief-open" onClick={focusForOpen(() => onOpen?.(item))} aria-label={`Read ${item.title}`}>
      <span><small>{typeLabel}{raw.duration_label ? ` · ${raw.duration_label}` : ""}</small><strong>{item.title}</strong></span>
      <span aria-hidden="true">→</span>
    </button>
    {onDetails && <button className="fw-read-brief-details" onClick={focusForOpen(() => onDetails(item))} aria-label={`Details & tools for ${item.title}`}>Details &amp; tools</button>}
  </div>;
}


function ReadCard({ eyebrow, title, accent = "plum", children, style, className }) {
  // CLEAN (§2.7): one shared clean surface — white, a single soft lift, a gold eyebrow carrying its
  // colourway meaning-rosette (the per-card floral detail Halli kept). No texture, no rainbow rim.
  return (
    <CleanCard style={style} className={className}>
      {eyebrow ? <Eyebrow cw={accent} align="left">{eyebrow}</Eyebrow> : null}
      {title ? <Title align="left" size={21}>{title}</Title> : null}
      {children}
    </CleanCard>
  );
}

export default function ReadFocus({ continueCards = [], articleCards = [], storyCards = [], followedCategories = [], phaseWord, onOpen, onDetails, onBooks, legacyRecovery = false, onRecoverLegacy, presentation, calmLayout = false, editorialPreview = false, visualEdition = false, segment = "all" }) {
  const [recovering, setRecovering] = useState(false);
  const [recoveryError, setRecoveryError] = useState(false);
  const recover = async () => {
    if (recovering) return;
    setRecovering(true);
    setRecoveryError(false);
    try {
      if (!await onRecoverLegacy()) setRecoveryError(true);
    } catch { setRecoveryError(true); }
    finally { setRecovering(false); }
  };
  const recovery = legacyRecovery && onRecoverLegacy ? <div className="fw-read-legacy-recovery">
    <p>Old reading places on this device? If they were yours, bring them into this account.</p>
    <button type="button" disabled={recovering} onClick={recover}>{recovering ? "Checking places…" : "Bring my places here"}</button>
    {recoveryError && <p role="alert">We couldn’t bring those places here. Try again.</p>}
  </div> : null;
  const hasAny = continueCards.length || articleCards.length || storyCards.length;
  if (!hasAny) {
    if (segment === "rest") return recovery;
    return (
      <ReadCard eyebrow="Something to read" title="Fresh reads land here">
        <p style={{ fontFamily: SERIF, fontSize: 16, color: C.ink, lineHeight: 1.6, margin: 0 }}>No new reads just now. Books is next door if you fancy a chapter.</p>
        {onBooks && <button type="button" className="fw-focused-button" onClick={onBooks}>Open Books</button>}
        {segment !== "lead" && recovery}
      </ReadCard>
    );
  }
  const featured = articleCards[0] || null;
  const restArticles = featured ? articleCards.slice(1) : articleCards;
  const summary = `${continueCards.length ? `${continueCards.length} on the go · ` : ""}${articleCards.length} fresh read${articleCards.length === 1 ? "" : "s"}${!presentation && phaseWord ? ` tuned to your ${phaseWord} week` : ""}${storyCards.length ? ` · ${storyCards.length} to lose yourself in` : ""}.`;

  if (calmLayout) {
    // A saved place is the strongest honest recommendation we have. An original
    // whole-life essay changes the subject from the existing fiction-heavy
    // archive; the full article/history list stays one tap away.
    const namedResume = continueCards.find(item => !/^Project Gutenberg book \d+$/i.test(item.title || ""));
    const labelledFiction = storyCards.find(item => !item.archived && /fiction/i.test(item._raw?.author_name || item.sourceName || ""));
    const previewEssays = editorialPreview ? articleCards.filter(item => item._raw?.editorial_local && String(item._raw.content_type).toUpperCase() === "ARTICLE") : [];
    const followed = Array.isArray(followedCategories) ? followedCategories : [];
    const matchingEssay = followed.map(value => previewEssays.find(item => String(item._raw?.category || "").toLowerCase() === String(value).toLowerCase())).find(Boolean);
    const reviewedEssays = editorialPreview ? [] : articleCards.filter(item => !item.archived && isReviewedEditorial(item._raw));
    const matchingReviewed = followed.map(value => reviewedEssays.find(item => String(item._raw?.category || "").toLowerCase() === String(value).toLowerCase())).find(Boolean);
    const reviewedLead = matchingReviewed || reviewedEssays[0] || null;
    const completeEditorial = (editorialPreview && (matchingEssay || previewEssays[0])) ||
      reviewedLead || articleCards.find(item => item._raw?.editorial_local || (!item.archived && item.body?.length));
    const currentStory = storyCards.find(item => !item.archived && item.body?.length);
    // A reviewed first-party essay opens the main Read issue, with her saved
    // place directly beneath. Without one, retain the prior resume-first order.
    const chosen = editorialPreview && completeEditorial?._raw?.editorial_local
      ? completeEditorial || namedResume || continueCards[0] || labelledFiction || currentStory || null
      : reviewedLead || namedResume || continueCards[0] || completeEditorial || labelledFiction || currentStory || null;
    const primary = continueCards.find(item => item.id === chosen?.id) || chosen;
    const isResume = item => !!item?.id && continueCards.some(saved => saved.id === item.id);
    const nextDifferent = (...choices) => choices.find(item => item?.id && item.id !== primary?.id) || null;
    const second = isResume(primary) ? nextDifferent(completeEditorial, labelledFiction, currentStory)
      : reviewedLead && primary?.id === reviewedLead.id ? nextDifferent(namedResume, continueCards[0], labelledFiction, currentStory)
      : storyCards.includes(primary) ? nextDifferent(completeEditorial) : nextDifferent(labelledFiction, currentStory);
    const used = new Set([primary?.id, second?.id]);
    const remaining = [
      ...continueCards.map(item => ({ item, label: "Continue" })),
      ...articleCards.map(item => ({ item, label: "Read" })),
      ...storyCards.map(item => ({ item, label: "Read" })),
    ].filter(({ item }) => item && !used.has(item.id) && used.add(item.id));
    const primaryIsResume = isResume(primary);
    const archiveOnly = !editorialPreview && !primary && (articleCards.length > 0 || storyCards.length > 0);
    const emptyLine = archiveOnly ? "No fresh page today." : "No new read just now. Try Books next door.";
    const lead = <ReadCard className="fw-selected-reading-choice fw-selected-lead" eyebrow={visualEdition || editorialPreview ? undefined : primaryIsResume ? "Your saved place" : "Your next page"} accent="plum">
      {presentation && <SelectedRoomDetail section="read"/>}
      {!primary ? <div className="fw-calm-read-empty"><p>{emptyLine}</p>{!archiveOnly && onBooks && <button type="button" className="fw-focused-button" onClick={onBooks}>Open Books</button>}</div>
        : visualEdition || editorialPreview ? <ReadEditionChoice item={primary} onOpen={onOpen} onDetails={onDetails} resume={primaryIsResume} reason={(editorialPreview && matchingEssay?.id === primary.id) || (matchingReviewed?.id === primary.id) ? `Because you follow ${chosen._raw.category}` : undefined}/>
        : <CalmFindRow item={primary} onOpen={onOpen} onDetails={onDetails} label={primaryIsResume ? "Continue" : "Read"}/>}
    </ReadCard>;
    const more = <>
      {second && <div style={segment === "all" ? { marginTop: 16 } : undefined}>
        {visualEdition || editorialPreview ? <ReadEditionChoice item={second} onOpen={onOpen} onDetails={onDetails} resume={isResume(second)} compact/>
          : <CalmFindRow item={second} onOpen={onOpen} onDetails={onDetails} label={isResume(second) ? "Continue" : "Read"}/>}
      </div>}
      <CalmMore enabled={remaining.length > 0} title={`${archiveOnly ? "Browse older reads" : "Browse all reading"} · ${remaining.length}`}>
        {remaining.map(({ item, label }) => <CalmFindRow key={item.id} item={item} onOpen={onOpen} onDetails={onDetails} label={label}/>)}
      </CalmMore>
    </>;
    const issueFeature = editorialPreview && previewEssays[0];
    const issueGuide = editorialPreview && articleCards.find(item => item._raw?.editorial_local && String(item._raw?.content_type || "").toUpperCase() === "GUIDE");
    const issueNews = editorialPreview && articleCards.find(item => isCurrentEditorialNews(item._raw));
    const issueLead=issueFeature && previewEssays.find(item => item.id !== primary?.id) || null;
    const issueFiction=editorialPreview && articleCards.find(item => item._raw?.editorial_local && /STORY|FICTION/i.test(String(item._raw?.content_type || "")));
    const issueBriefs=[issueLead,issueGuide,issueNews,issueFiction].filter(item => item && item.id !== primary?.id);
    const issueResume=editorialPreview && namedResume?.id !== primary?.id ? namedResume : null;
    const issueUsed=new Set([primary?.id,issueResume?.id,...issueBriefs.map(item=>item.id)]);
    const issueArchive=[...continueCards,...articleCards,...storyCards].filter(item => item && !issueUsed.has(item.id) && issueUsed.add(item.id));
    const issueMore=issueFeature ? <>
      {issueResume && <div className="fw-read-issue-resume"><ReadEditionChoice item={issueResume} onOpen={onOpen} onDetails={onDetails} resume compact/></div>}
      {issueBriefs.length > 0 && <div className="fw-read-brief-list" aria-label="Useful reads in this issue">{issueBriefs.map(item=><ReadIssueBrief key={item.id} item={item} onOpen={onOpen} onDetails={onDetails}/>)}</div>}
      <CalmMore enabled={issueArchive.length > 0} title={`Browse all reading · ${issueArchive.length}`}>
        {issueArchive.map(item=><CalmFindRow key={item.id} item={item} onOpen={onOpen} onDetails={onDetails} label={isResume(item) ? "Continue" : "Read"} context={item._raw?.editorial_local && /NEWS/i.test(String(item._raw.content_type || "")) && !isCurrentEditorialNews(item._raw) ? "Past edition · source recheck needed before relying on this" : undefined}/>)}
      </CalmMore>
    </> : more;
    const visibleMore=editorialPreview ? issueMore : more;
    const hasMore=editorialPreview && issueFeature ? !!(issueResume || issueBriefs.length || issueArchive.length) : !!(second || remaining.length);
    if (segment === "lead") return lead;
    if (segment === "rest") return hasMore || recovery ? <ReadCard className="fw-selected-reading-rest" eyebrow={editorialPreview && issueFeature ? "In this issue" : archiveOnly ? "The archive" : "More at the reading desk"} accent="plum">{recovery}{visibleMore}</ReadCard> : null;
    return <ReadCard className="fw-selected-reading-choice" eyebrow="Your next page" accent="plum">
      {presentation && <SelectedRoomDetail section="read"/>}
      {!primary ? <div className="fw-calm-read-empty"><p>No new read just now. Try Books next door.</p>{onBooks && <button type="button" className="fw-focused-button" onClick={onBooks}>Open Books</button>}</div>
        : visualEdition || editorialPreview ? <ReadEditionChoice item={primary} onOpen={onOpen} onDetails={onDetails} resume={primaryIsResume} reason={(editorialPreview && matchingEssay?.id === primary.id) || (matchingReviewed?.id === primary.id) ? `Because you follow ${chosen._raw.category}` : undefined}/>
        : <CalmFindRow item={primary} onOpen={onOpen} onDetails={onDetails} label={primaryIsResume ? "Continue" : "Read"}/>}
      {recovery}{visibleMore}
    </ReadCard>;
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
      {/* 0 · section-specific, stateful summary */}
      {!calmLayout && <Summary Icon={BookOpen} cw="plum">{summary}</Summary>}

      {/* 1 · CONTINUE — resume where she left off, in place */}
      {continueCards.length ? (
        <ReadCard className="fw-selected-resume" eyebrow="Pick up where you left off" title="Reading now" accent="plum">
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            {continueCards.map((it) => calmLayout ? <CalmFindRow key={it.id} item={it} onOpen={onOpen} onDetails={onDetails} label="Continue"/> : <CoverCard presentation={presentation} key={it.id} item={it} onOpen={() => (onDetails || onOpen)?.(it)} onConsume={presentation ? () => onOpen?.(it) : undefined} consumeLabel={it._continue ? "Continue" : "Read"} />)}
          </div>
        </ReadCard>
      ) : null}

      {/* 2 · TODAY'S READ — the top personalised editorial pick, featured */}
      {featured ? (
        <ReadCard className="fw-selected-lead" eyebrow={presentation ? "On the reading desk" : "Chosen for you today"} title="Today's read" accent="crimson">
          {presentation && <SelectedRoomDetail section="read"/>}
          <CoverCard presentation={presentation} previewText={calmLayout ? firstSentences(featured.summary || featured.excerpt,1) : undefined} item={featured} onOpen={() => (onDetails || onOpen)?.(featured)} onConsume={presentation ? () => onOpen?.(featured) : undefined} consumeLabel={featured._continue ? "Continue" : "Read"} />
        </ReadCard>
      ) : null}

      {/* 3 · FRESH READS — the ranked feed */}
      {restArticles.length ? (
        <ReadCard className="fw-selected-fresh" eyebrow="A fresh page" title="Fresh reads & guides" accent="plum">
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            {restArticles.slice(0, calmLayout ? 1 : undefined).map((it) => calmLayout ? <CalmFindRow key={it.id} item={it} onOpen={onOpen} onDetails={onDetails}/> : <CoverCard presentation={presentation} key={it.id} item={it} compact onOpen={() => (onDetails || onOpen)?.(it)} onConsume={presentation ? () => onOpen?.(it) : undefined} consumeLabel={it._continue ? "Continue" : "Read"} />)}
            <CalmMore enabled={calmLayout && restArticles.length > 1} title={`More reads & guides · ${Math.max(0, restArticles.length - 1)}`}>
              {calmLayout && restArticles.slice(1).map(it => <CalmFindRow key={it.id} item={it} onOpen={onOpen} onDetails={onDetails}/>)}
            </CalmMore>
          </div>
        </ReadCard>
      ) : null}

      {/* 4 · STORIES & FICTION */}
      {storyCards.length ? (
        <ReadCard className="fw-selected-fiction" eyebrow="Get lost in one" title="Stories & fiction" accent="crimson">
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            {storyCards.slice(0, calmLayout ? 1 : undefined).map((it) => calmLayout ? <CalmFindRow key={it.id} item={it} onOpen={onOpen} onDetails={onDetails}/> : <CoverCard presentation={presentation} key={it.id} item={it} compact onOpen={() => (onDetails || onOpen)?.(it)} onConsume={presentation ? () => onOpen?.(it) : undefined} consumeLabel={it._continue ? "Continue" : "Read"} />)}
            <CalmMore enabled={calmLayout && storyCards.length > 1} title={`More stories · ${Math.max(0, storyCards.length - 1)}`}>
              {calmLayout && storyCards.slice(1).map(it => <CalmFindRow key={it.id} item={it} onOpen={onOpen} onDetails={onDetails}/>)}
            </CalmMore>
          </div>
        </ReadCard>
      ) : null}

      <Foot>{presentation ? "A rabbit hole, with better punctuation." : "A chapter or an article at a time, at your pace — your place is saved, nothing expires."}</Foot>
    </div>
  );
}
