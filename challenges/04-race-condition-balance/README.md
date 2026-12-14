# Concurrent credit ledger

## Target scenario

Participants review a checkout service that validates single-use promotional vouchers and updates user store credits.

## Security mechanism

The handler reads the voucher state, verifies eligibility in application memory, and writes the updated balance in separate database statements without a transaction lock. Concurrent requests evaluate the initial unredeemed state at the same time, allowing a one-time balance transition to apply multiple times.

## Defensive mitigation

Perform eligibility checks and state mutations inside a single atomic database transaction with row-level locking or unique constraint enforcement. Design state transitions to be idempotent using unique redemption keys.
