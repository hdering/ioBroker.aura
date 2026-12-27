/**
 * Grab strips along the left and right edge of an operable embedded document.
 *
 * A cross-document iframe keeps its touches to itself, so a Panels widget never
 * sees the swipe that starts on one and the user is stuck on that slide (#288).
 * The strips are host DOM: a swipe starting there bubbles to the Panels viewport.
 *
 * Rendered wherever a widget embeds an operable page, but switched on by CSS only
 * (index.css, `.aura-swipe-edge`): inside a Panels slide and on a touch device.
 * Going by the DOM instead of a context keeps them out of fullscreen and popups,
 * which are portals and leave the slide.
 */
export function SwipeEdges() {
    return (
        <>
            {(['left', 'right'] as const).map((side) => (
                <div
                    key={side}
                    className="aura-swipe-edge absolute inset-y-0 z-[1]"
                    style={{ [side]: 0 }}
                    // A tap on the strip is a tap on the page that missed — it must not
                    // run the widget's click action, which has its own button here.
                    onClick={(e) => e.stopPropagation()}
                />
            ))}
        </>
    );
}
