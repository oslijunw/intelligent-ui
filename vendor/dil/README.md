# DIL implementation provenance

Adapted from [Disdjj/intelligent-ui-demo](https://github.com/Disdjj/intelligent-ui-demo),
commit `33297b8629c82fa5b7cc15dcd157ce90821463f3`, MIT © 2026 DJJ.
See [LICENSE](LICENSE). The reference article is
[Intelligent UI 实现详解](https://blog.pdjjq.org/post/detailed-explanation-of-intelligent-ui-implementation-4rp54).
This is the article author's replica, not an official OpenAI SDK.

The retained source covers the compiler, component renderer, styles, Worker,
iframe bootstrap and host transport. Local adaptations include:

- Acorn syntax validation in the browser, replacing the Node VM dependency.
- Literal fenced/inline code, Markdown escapes and incomplete-token handling
  during streaming. Code fences are never unwrapped into executable UI.
- Separate prose fallback, keyed child reconciliation, focus preservation,
  instance-local factories, accessibility and explicit listener/observer cleanup.
- Local named state and user-event-only host actions; failed program updates keep
  the preceding handlers, and the Worker has restricted IO and frozen prototypes.
- Prebuilt `srcdoc` with a pinned CSP bootstrap; bounded watchdog recovery,
  quarantine, disposal of message ports and object URLs.

The compiler and renderer are bundled with their runtime dependencies, Acorn and
Marked. Their MIT notices and this license are distributed with both JavaScript
bundles as `LICENSES.txt`. No upstream demo server, chat backend, or model provider
is included.
