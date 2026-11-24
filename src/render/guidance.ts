/**
 * Art direction the client agent reads in tool descriptions. The renderer
 * handles layout, colour and type; these rules cover what only the agent can
 * choose: which screens, in what order, in what state, with what words.
 */
export const TASTE_GUIDANCE =
  'Taste is the job. Store screenshots are a campaign, not a gallery of routes. Each frame must earn a place in the row: one idea, mid-task, populated, and specific to this product. Prefer the signature appearance (the light or material the brand is known for) over a generic dark dump. If a slide would look interchangeable with a competitor, recapture. Reject noun-only headlines ("Home", "Roommates", "Add an expense"), empty cream fields with a tiny phone, debug chrome, and any set whose captions do not form one spoken arc.';

export const SCREEN_STORY_GUIDANCE =
  'Plan screens as one story, ordered for the store row, not by app navigation: 1) the hook, the screen that shows the core promise working; 2-4) one benefit per screen, most valuable first; last) the differentiator or the moment of relief (a finished, settled, synced, or done state). Aim for 4-6 screens. Every screen must show a populated, believable state: real-looking names, amounts and content. Never use empty states, placeholder inputs, error banners, onboarding, permission prompts, or debug chrome (dev menus, "Demo" chips, debug toasts).';

export const CAPTURE_STATE_GUIDANCE =
  "Capture from a release build so dev-only UI is gone. Seed or reuse demo data before the first screenshot, fill forms with plausible values and dismiss the keyboard, and pin the status bar (iOS: xcrun simctl status_bar <udid> override --time 9:41 --batteryState charged --batteryLevel 100 --wifiBars 3 --cellularBars 4). Switch the simulator to the product's signature appearance before the first shot.";

export const CAPTION_GUIDANCE =
  'Captions carry the story. The renderer cycles slides through the brand palette, adds the app name on the first slide, and frames the capture in a device. Headline: 2-5 words, a benefit in the user\'s words, verb-led or a sharp contrast ("Split bills, *not* friendships"). Wrap exactly one key word in *asterisks* to highlight it. No app name, no ranking or price claims, no "new". Subhead: one concrete line of at most 7 words that the screenshot visibly proves. Read the headlines in order: they should form one sentence-like arc, with no two slides saying the same thing.';
