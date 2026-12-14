# Token algorithm trust

## Target scenario

Participants inspect a stateless API gateway that issues asymmetric session tokens and provides a public key discovery route.

## Security mechanism

The verification layer relies on the algorithm identifier inside the unverified token header to select how to check the signature. When an asymmetric public key is mistakenly reused as a symmetric HMAC secret or an unauthenticated algorithm is accepted, an untrusted caller can forge valid claims.

## Defensive mitigation

Pin a single expected signing algorithm on the server and ignore algorithm preferences carried by incoming tokens. Separate verification keys by algorithm type so public keys are never passed into symmetric verification routines.
