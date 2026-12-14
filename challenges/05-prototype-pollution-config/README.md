# Recursive config merge

## Target scenario

Participants inspect a Node.js service that accepts nested JSON preference payloads and merges them into default configuration objects.

## Security mechanism

A custom recursive merge function copies properties from untrusted JSON objects into target objects without filtering prototype-chain keys. Mutating shared object prototypes injects unexpected default properties into downstream authorization or template rendering logic.

## Defensive mitigation

Validate incoming JSON against a strict schema and use `Map` or null-prototype objects for untrusted key-value dictionaries. Reject reserved prototype keys before copying properties during any merge operation.
