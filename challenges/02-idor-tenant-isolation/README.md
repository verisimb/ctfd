# Tenant boundary drift

## Target scenario

Participants audit a SaaS document API that separates organizations by tenant identifier while serving nested export records.

## Security mechanism

The route handler authenticates the session cookie but queries the requested resource solely by a caller-supplied record identifier. Because the data access query omits an authorization filter tying the record to the authenticated tenant, one organization can read another organization's objects.

## Defensive mitigation

Enforce tenant and role checks inside the data access layer on every read and write operation. Prefer non-guessable identifiers alongside mandatory server-side ownership predicates.
