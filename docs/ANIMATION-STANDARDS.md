# Motion and interaction

Start with the task. A menu opening should make its relationship to the trigger obvious. A portfolio transition can preserve the selected image while detail appears. Remove effects that delay reading or block the next action.

## Choose the lightest suitable approach

Use CSS transitions for feedback, keyframes for short sequences and Intersection Observer for viewport triggers. Consider native View Transitions with a fallback for navigation. Use Motion (Framer Motion) for coordinated layout changes, gestures or exit states. Reserve GSAP and ScrollTrigger for complex timelines or pinned storytelling. No library is required across every page. Load optional tools only where used, clean up listeners and observers on unmount, and keep content readable if scripting or motion is disabled.

## Specify each interaction

In DESIGN.md record the trigger, affected element, initial and final state, timing, interruption behaviour, keyboard equivalent and reduced-motion fallback. For example, a project thumbnail lifts 4px over 180ms on pointer hover or keyboard focus, reverses on exit and stays still under reduced motion. The title and link remain available throughout.

```css
.project:focus-visible {
  outline: 3px solid currentColor;
  outline-offset: 4px;
}
@media (prefers-reduced-motion: no-preference) {
  .project {
    transition: transform var(--motion-short, 180ms) ease-out;
  }
  .project:is(:hover, :focus-visible) {
    transform: translateY(-4px);
  }
}
```

## Implement and verify

- Prefer CSS for simple states. Use client components for browser APIs. Register external animation packages as runtime dependencies. Dispose of listeners, observers, timelines and timers on unmount.
- Keep essential content visible before hydration. Let users skip or pause prolonged moving content. Respect reduced motion in scripts as well as CSS. Provide a usable still frame.
- Test touch, focus, rapid toggling, Escape, route changes and back navigation. Closing a modal returns focus to its trigger. Avoid trapping scroll after dismissal.
- Check normal motion manually. Automated capture requests reduced motion and disables animations, so a still screenshot cannot verify timing or cleanup.
