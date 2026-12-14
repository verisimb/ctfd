# Link preview boundary

## Target scenario

Participants evaluate an application server that fetches user-provided URLs to render link previews inside a shared container network.

## Security mechanism

The URL validator checks only the raw hostname string before sending the HTTP request, leaving DNS resolution, HTTP redirects, and alternative IP representations unchecked. An attacker can direct the server's outbound HTTP client toward loopback or internal metadata addresses across the trust boundary.

## Defensive mitigation

Resolve hostnames once, validate the resolved IP against an explicit allowlist of public address ranges, and disable automatic redirects or revalidate every redirect target. Isolate outbound fetchers on a restricted egress network with no access to internal metadata endpoints.
