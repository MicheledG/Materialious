# Parity gaps against YouTube, 2026-12-14

State after rounds 1 to 10 of the live sessions (`docs/tv-live-session-2026-12-14.md`). Gaps are
ranked by what the owner would notice first. Impact is for a daily user of one account; effort is
S (a day or less), M (a few days), L (a week or more). "Blocked" says whether Invidious or YouTube
itself prevents the feature, as far as is known today; a gap marked "not audited" has not been
compared against youtube.com yet and may not be a gap at all.

## Web, desktop and mobile

| # | Gap | Impact | Effort | Blocked by |
|---|---|---|---|---|
| 1 | Channel Home and Community tabs. The page has Videos, Shorts, Live, Playlists and About. | Medium | L | Yes: Invidious has no such tabs; YouTube.js could parse them but they change often |
| 2 | Live chat on streams. | Medium | L | Partly: Invidious has none; YouTube.js can read it, posting needs a YouTube login |
| 3 | Posting or liking comments, and a real Like or Subscribe on the YouTube account. Likes and Watch later are local playlists by design, so YouTube never learns of them. | Medium | n/a | Yes: no YouTube sign-in in this product |
| 4 | End screens and info cards. | Low | M | Partly: YouTube.js exposes end screens, Invidious does not |
| 5 | History search covers only the loaded pages. **Done in round 12**: it now reads on through the whole history. | none | done | No |
| 6 | Push notifications for new uploads (the bell sets Home weight only). | Medium | L | No, but needs web push on the backend and a PWA install |
| 7 | Mini player, theatre and speed keys are in. Not exercised live: the mini player on a phone, and dragging it. | Low | S | No |
| 8 | Playlist management. **Round 12**: videos can be removed from an owned playlist (Select, then Remove). Still missing: reorder and rename on Materialious playlists. | Low | M | Partly: Invidious cannot reorder |
| 9 | Search: no voice button (accepted), no "Features" filters beyond what Invidious offers. | Low | S | Yes for the filters |
| 10 | Captions: on-screen indicator and toggle are in; auto-translate captions. Not audited. | Low | M | Partly |

## Web rounds, 2026-12-15 (web-r1 to web-r3)

Overnight rounds on web desktop, mobile web and the installed PWA. Evidence is from Playwright on
the mocks (`scripts/webr*.mjs`, one JSON line per check) unless a row says live.

| Round | Item | State |
|---|---|---|
| 1 | Watch description keeps every time as a seek link (Invidious jump links, watch links, bare `12:30` up to the video length); before, a lone time or one inside a sentence was dropped | Done, click seeks 0 to 60 s |
| 1 | `?` opens a keyboard shortcuts dialog (also in the profile menu on wide screens); rebound keys show their new caps | Done |
| 1 | Subscriptions: the new-upload ring clears when the channel page is opened, new channels sort first, the Channels list shows the same dot | Done |
| 1 | Pull to refresh on Home and Subscriptions on touch devices (the shell scrolls in its own container, so the browser's own never fired) | Done, short pull 0 requests, full pull 1 |
| 1 | Home skeleton cards while the first feed page and sources load | Done |
| 1 | Install app entry in the profile menu from `beforeinstallprompt` | Done, prompt fires once |
| 1 | axe-core on nine pages, phone and desktop: serious or critical 0 (was Search filters, History, Settings list, header tooltip label) | Done; moderate `page-has-heading-one` and `region` remain |
| 2 | End of video on the new interface (autoplay off or no next video): a Replay button and up to six related videos over the player, replacing the bare paused frame; the autoplay countdown is unchanged | Done, phone 2 cards, desktop 6, Replay 44 px, replay restarts and closes it |
| 2 | First load of Home on a throttled phone (4x CPU, 1.6 Mbit/s, 150 ms RTT), production build: the 819 KB gz password word list and the Shaka player were in the first bundle; both load on demand now | FCP 16.4 s to 12.2 s, LCP 18.9 s to 14.5 s, TBT 1171 ms to 915 ms, JS transferred 2468 KB to 1651 KB; Watch LCP 12.8 s, CLS 0.002 |
| 2 | axe: every page has an h1 (visually hidden on list pages) | Done, phone Home and Watch 0 findings; desktop keeps `region` (9 to 15 nodes, moderate) |
| 2 | Offline shell: found that the service worker is built but never registered, so the installed app has no offline shell. A plain registration would precache 722 files (18.9 MiB) and the SvelteKit fallback page is not in that list | Not done, reverted; needs an injectManifest worker with a small shell precache and runtime caching |

## PWA

| # | Gap | Impact | Effort | Blocked by |
|---|---|---|---|---|
| 1 | Offline viewing: downloads are files saved by the browser, not an in-app library that plays offline. | Medium | L | No |
| 2 | Background playback on a phone (screen off) depends on the browser; Media Session metadata and position are set, but iOS Safari still pauses. | Medium | n/a | Yes, browser policy |
| 3 | Share target (receive a YouTube link and open it in the app). Present: `/share` handles the system share sheet. | none | done | No |
| 4 | Web push (see web 6). | Medium | L | No |

## TV (Tizen, Samsung)

| # | Gap | Impact | Effort | Blocked by |
|---|---|---|---|---|
| 1 | Search typing: 22 to 23 key presses for four letters on the on-screen keyboard. No voice input. | High | M for a faster keyboard, n/a for voice | Voice: believed blocked, a web app on Tizen has no access to the remote's microphone; not confirmed |
| 2 | Everything below is built and simulator-tested only; none of it has run on the real TV (list at the end). | High | S (a session with the TV) | Needs the owner's TV |
| 3 | Channel Home and Community tabs, live chat, comments posting: same as the web, plus no keyboard-friendly way to write. | Low | L | Yes |
| 4 | Digest shelves can still crowd the top on a profile with many prolific channels; capped at two, order For you, Shorts, Continue, digests. Real feel unknown. | Medium | S to tune | No |
| 5 | Quality: Auto reads "Auto (1080p)" from adaptation events; a manual 4K option is capped by the screen restriction to 1080p. | Low | S | No (panel limit) |
| 6 | Comments and description open as panels; no "show replies" depth beyond one level. Not audited. | Low | M | No |

## TV items that need the real TV

Install the staged package first (`C:\Users\miche\wgt-stage-tv\Materialious.wgt`, built from the
latest `tv-live-*` branch with `scripts/package-tizen.sh`'s steps, signed with the `michele`
profile; do not install without the owner's say). Then, in this order, with what to look for:

1. **Quality and ABR.** Open any 1080p video; the pill must read "Auto (1080p)" within a few
   seconds and the picture must be sharp. Before the fix it stayed at a low rung. Switch to a manual
   rung and back to Auto.
2. **Single spinner.** From a cold start of a video, exactly one spinner shows, over the poster,
   until playback starts; seek and buffer once and confirm there is never a second ring.
3. **Home order and first focus.** Home opens on the first For you card (not a chip). Rows, top to
   bottom: For you, Shorts (unless hidden by setting), Continue watching, at most two digest
   shelves, the rest, Trending.
4. **Shorts.** Row 2 is reachable with one Down; a Short opens the vertical player; Down plays the
   next one; Back returns to the card it came from.
5. **Topic chips.** The strip sits at the bottom of the hero (All plus up to five topics). Up from
   the first card reaches it; picking a topic shows Continue plus one row for that topic; All
   restores the shelves. Check the strip fits at the TV's real font scale.
6. **Digest cap.** With the real subscription list, count digest shelves (must be 2 or fewer) and
   check no channel fills the first screen.
7. **Like.** More menu, last row: "Mi piace" saves with a toast; the video appears in Library, Liked
   videos, and in the web and native app's "Liked videos" list; "Rimuovi Mi piace" undoes it.
   Leave the list as found.
8. **Bell.** On a subscribed channel the bell button cycles Personalizzate, Tutte, Nessuna; set it
   back to the level it had.
9. **Press budgets.** Re-walk the task list (docs/TV-PARITY.md) with the real remote: Shorts within
   3 presses, profile switch within 7, search within 31.
10. **Storyboard preview on seek**, **Why this video** menu and **history seed** (Home reflects the
    Takeout import) on real data.
11. **Performance.** Hold Right on a 40-card row: no dropped focus or flicker (Chromium 69 on the
    TV's CPU is the limit, not the simulator's).

### Results of the live session (round 13, 2026-12-14)

| # | Item | Result |
|---|------|--------|
| 1 | Quality and ABR | Fixed and passed: Auto floors at 720p on TV, no 240p drop over 2 minutes |
| 2 | Single spinner | Pass: one ring at most |
| 3 | Home order, first focus | Pass: For you, Continue, two digests, rest (Shorts hidden by setting) |
| 4 | Shorts | Not testable: the instance's Shorts endpoint returns parse errors |
| 5 | Topic chips | Pass |
| 6 | Digest cap | Pass: two shelves |
| 7 | Like | Pass; undo not run (load budget), one Liked entry left behind |
| 8 | Bell | Pass, restored |
| 9 | Press budgets | Not re-walked live; simulator budgets unchanged |
| 10 | Seek preview, Why this video, history seed | Pass; Home shows digests and topics built from the profile |
| 11 | Performance | About 8 fps while a key repeats; no drops |
