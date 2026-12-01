# Workflows traffic in chats

The Workflows module runs its tasks, test runs and Build with Talyx through the bots' chats, the
same path as typing in them. The chats leave that traffic to the Workflows page: a turn a
Workflows message opens (a brief, a test brief, a builder request, a stop) is left out with every
reply in it, and so is any reply that only reports a task's steps. A reply that waits on you
(`step=needs-you`, or `step=ready` for an approval), a failed reply and a stopped one still show.
The roster shows the bot's description instead of a Workflows preview, and Workflows traffic marks
no bot unread. Module pages follow a bot's reply as it streams through the host's `chat.watch`.

## Sub-features

- `traffic-hidden` leaves a Workflows turn and its replies out of the transcript and the chat's
  search.
- `traffic-waits` keeps a reply that asks you something or waits for your approval, as a status
  row.
- `traffic-preview` shows the bot's description in its roster row while its newest message is
  Workflows traffic, with no unread dot.
- `traffic-watch` streams Talyx's answer into the Workflows editor (Build with Talyx) while it is
  written.

## How to get to it (user POV)

- Start a task, a test run or Build with Talyx on the Workflows page, then open the bot's chat
  from the roster.

## Driving it with control-talyx

Preconditions:

- An isolated run with the engine installed into the run's home, a provider and a throwaway bot
  (see [First-run setup](./first-run-setup.md)), and the Workflows module loaded into the run
  (talyx-modules: `TALYX_USER_DATA=<run userData> npm run try -- workflows`, then activate the
  license through the dev bridge's `modules:activate`).

- **Build.** In the browser renderer (`http://localhost:5173`), open Workflows, New workflow, and
  send a request in Build with Talyx naming the throwaway bot. The plan streams in.
- **Chats.** Open the throwaway bot's chat and Talyx's chat from the roster. No brief, test brief,
  builder request or status line shows; the roster rows show each bot's description.
- **Proof.** Run `control-talyx browser snapshot` and `control-talyx browser screenshot` into
  `/tmp/talyx-verify/evidence/workflow-traffic/`.

## Gotchas

- The browser renderer and the Electron window are two renderers with their own module page:
  drive the module in one of them only.
- Proven 2026-11-30 in an isolated run (#91) with a throwaway `Developer` bot on a router model.
