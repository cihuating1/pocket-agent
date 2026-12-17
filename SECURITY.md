# Security Policy

## Supported Versions

| Version | Supported |
| :--- | :---: |
| `1.x` | ✅ |

## Security Model & Hardening Guidelines
Because PocketAgent wraps local AI coding CLIs with shell/file access, please follow these deployment practices:
- **Never expose the port directly to the public internet without TLS + authentication.** PocketAgent binds to `127.0.0.1` by default.
- Always configure a strong random `consoleToken` (automatically generated when using `npm run quickstart`).
- For remote access, prefer **Tailscale**, **Cloudflare Access / Tunnel**, or **Nginx with HTTPS + mTLS**.
- Keep `fileRoots` strictly limited to intended workspace directories.

## Reporting a Vulnerability
If you discover a security vulnerability, please **do not** open a public issue. Instead, report it privately via GitHub Security Advisories (`Security -> Advisories -> Report a vulnerability`) in this repository. We will acknowledge reports within 48 hours and coordinate a fix before public disclosure.
