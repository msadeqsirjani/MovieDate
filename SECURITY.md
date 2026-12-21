# Security

MovieDate is intended for a small, private self-hosted deployment. Configure HTTPS, a private registration code, storage quotas, and the exact external origin. Put the app behind a reverse proxy or private VPN. Never expose the data directory through a static file server.

The service hashes passwords using Argon2id and stores hashes of session and invite tokens. Sessions use HttpOnly, SameSite cookies and the Secure attribute for HTTPS origins. State-changing endpoints and WebSocket upgrades check Origin against configured public origins and the host's enumerated local addresses. HTTPS requests receive a Secure session cookie. Trusted local HTTP access uses an HttpOnly, SameSite cookie without Secure so a phone on the same network can authenticate. Use local HTTP only on a trusted network. Media and job endpoints require authenticated access.

The URL importer only accepts HTTP(S) on ports 80 and 443, without embedded credentials. It resolves each redirect and rejects private, loopback, link-local and reserved addresses, pins validated DNS results for the request, disables proxy environment variables, and bounds transfer size/time. Add network-level egress restrictions in deployment as defense in depth.

Media tools receive generated internal paths and argument arrays. Supported containers are checked before probing and media-tool protocols are limited to file and pipe. Keep FFmpeg current, use the non-root container, restrict filesystem permissions and resources, and isolate the host as appropriate for untrusted files.

Report suspected vulnerabilities privately to the host administrator. Include a reproducible request or test case and avoid sending account passwords, session cookies, invitations or private movies.
